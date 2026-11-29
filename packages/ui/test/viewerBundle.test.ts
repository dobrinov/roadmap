import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildViewer, sourceStamp, stampOf } from '../../../apps/viewer/bundle';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (p: string) => readFileSync(join(root, p), 'utf8');

// HTML exports once shipped a viewer.js that nothing rebuilt, so they used an old parser. These keep it from coming back.
describe('viewer bundle', () => {
  it('is never a committed copy: both apps build it from the source', () => {
    expect(existsSync(join(root, 'apps/web/public/viewer.js'))).toBe(false);
    expect(read('apps/web/vite.config.ts')).toContain('viewerPlugin()');
    expect(read('apps/desktop/electron.vite.config.ts')).toContain('viewerPlugin()');
    expect(read('apps/desktop/package.json')).not.toContain('viewer/dist');
  });

  it('has a stamp that changes when any source file changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'viewer-stamp-'));
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'sub', 'a.ts'), 'export const a = 1;');
    const before = sourceStamp([dir]);
    expect(sourceStamp([dir])).toBe(before);
    writeFileSync(join(dir, 'sub', 'a.ts'), 'export const a = 2;');
    expect(sourceStamp([dir])).not.toBe(before);
  });

  it('builds from the current source, stamped with it', async () => {
    const code = await buildViewer();
    expect(stampOf(code)).toBe(sourceStamp());
    // Something only the current parser knows: the date log.
    expect(code).toContain('dateChanges');
    // The production JSX runtime, even when a dev server builds it.
    expect(code).not.toContain('jsxDEV');
    expect(stampOf('(function(){})()')).toBeNull();
  }, 120_000);
});
