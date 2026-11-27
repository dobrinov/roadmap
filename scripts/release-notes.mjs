// Copies this version's section of CHANGELOG.md into the desktop build, where
// electron-builder turns it into the release notes the app shows before restarting.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'apps/desktop/package.json'), 'utf8'));
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const sections = changelog.split(/^(?=## )/m);
const section = sections.find((s) => new RegExp(`^## v?${version.replace(/\./g, '\\.')}\\b`).test(s));
if (!section) {
  console.error(`CHANGELOG.md has no "## ${version}" section. Add one before releasing.`);
  process.exit(1);
}
writeFileSync(join(root, 'apps/desktop/build/release-notes.md'), `${section.trim()}\n`);
console.log(`Release notes for ${version} written.`);
