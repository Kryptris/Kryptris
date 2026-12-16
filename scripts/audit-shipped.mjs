// Audits the code Kryptris ships: advisories from `pnpm audit` (all dependencies) are kept only
// for packages in the shipped set (scripts/shipped-packages.mjs) and for Electron, which is a
// devDependency but ships as the runtime. High and critical ones fail.
//
//   node scripts/audit-shipped.mjs                      runs pnpm audit
//   node scripts/audit-shipped.mjs --report <file>      reads a saved `pnpm audit --json` report
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { packageInfo, resolvePackageDir, runPnpm, shippedPackages } from './shipped-packages.mjs';

const FAILING = new Set(['high', 'critical']);
const root = process.cwd();
const args = process.argv.slice(2);
const reportIndex = args.indexOf('--report');

const report = JSON.parse(
  reportIndex === -1
    ? // pnpm audit exits with 1 when it finds advisories; the JSON report is what counts.
      runPnpm(root, ['audit', '--json'], { allowedStatus: [0, 1] })
    : readFileSync(path.resolve(args[reportIndex + 1]), 'utf8'),
);
if (report === null || typeof report !== 'object' || typeof report.advisories !== 'object') {
  throw new Error('pnpm audit hat keinen gültigen Bericht geliefert.');
}

const shipped = await shippedPackages(root);
const electron = packageInfo(resolvePackageDir('electron', root));
shipped.set(`${electron.name}@${electron.version}`, electron);

const findings = [];
for (const advisory of Object.values(report.advisories)) {
  for (const finding of advisory.findings ?? []) {
    const key = `${advisory.module_name}@${finding.version}`;
    if (shipped.has(key)) findings.push({ key, id: advisory.id, severity: advisory.severity });
  }
}
findings.sort((left, right) => left.key.localeCompare(right.key) || left.id - right.id);
for (const { key, id, severity } of findings) process.stdout.write(`${key} ${id} ${severity}\n`);

const failing = findings.filter((finding) => FAILING.has(finding.severity));
if (failing.length > 0) {
  process.stderr.write(
    `${failing.length} Sicherheitshinweis(e) der Stufe high/critical in ausgelieferten Paketen.\n`,
  );
  process.exitCode = 1;
} else {
  process.stdout.write(
    `Audit bestanden: ${shipped.size} ausgelieferte Pakete, keine Hinweise der Stufe high/critical.\n`,
  );
}
