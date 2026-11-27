import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseChangelog, releasesBetween } from '../src/WhatsNew';

const root = new URL('../../../', import.meta.url);
const changelog = readFileSync(new URL('CHANGELOG.md', root), 'utf8');
const { version } = JSON.parse(readFileSync(new URL('apps/desktop/package.json', root), 'utf8'));

describe('changelog', () => {
  it('has a section for the version being built', () => {
    const r = parseChangelog(changelog);
    expect(r[0]!.version).toBe(version);
    expect(r[0]!.items.length).toBeGreaterThan(0);
  });

  it('shows only what is new since the last version seen', () => {
    const md = '## 1.2.0 — May\n- c\n\n## 1.1.0\n- b\n  more of b\n\n## 1.0.0\n- a\n';
    const all = parseChangelog(md);
    expect(all[1]!.items).toEqual(['b more of b']);
    expect(releasesBetween(all, '1.0.0', '1.2.0').map((x) => x.version)).toEqual(['1.2.0', '1.1.0']);
    expect(releasesBetween(all, '1.1.0', '1.1.0')).toEqual([]);
    expect(releasesBetween(all, null, '1.1.0').map((x) => x.version)).toEqual(['1.1.0', '1.0.0']);
  });
});
