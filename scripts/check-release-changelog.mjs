// The CHANGELOG section of the package version must carry its release date before a tag or draft
// release exists: the published release links to that file at the tag, and tags are never moved.
// --strict (tag push, publish) fails; otherwise a trial build only warns.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const strict = process.argv.includes('--strict');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const changelog = readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
const escaped = version.replaceAll('.', '\\.');
const heading = new RegExp(`^## \\[${escaped}\\] – (\\d{4}-\\d{2}-\\d{2})\\r?$`, 'mu');
const date = heading.exec(changelog)?.[1];

if (date !== undefined && !Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
  process.stdout.write(`CHANGELOG.md: [${version}] – ${date}\n`);
} else {
  const message = `CHANGELOG.md: Der Abschnitt [${version}] braucht das Veröffentlichungsdatum (## [${version}] – JJJJ-MM-TT).`;
  if (strict) {
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`::warning::${message}\n`);
  }
}
