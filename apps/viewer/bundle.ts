import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';

/**
 * The viewer bundled into HTML exports and the embed script, built from the current source.
 *
 * The apps used to serve a copy of `apps/viewer/dist/viewer.js` that nothing rebuilt, so exports shipped an old
 * parser and renderer (every `moved` line counted as an issue). Now the web and desktop apps add `viewerPlugin()`:
 * in development `/viewer.js` is built on request and rebuilt whenever the source changes; a production build writes
 * a fresh `viewer.js` next to the app. Each bundle starts with a stamp of the source it was built from.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');

/** Everything the viewer is built from. */
export const VIEWER_SOURCES = [join(here, 'src'), join(root, 'packages/ui/src'), join(root, 'packages/core/src')];

function filesIn(dir: string): string[] {
  return readdirSync(dir).sort().flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? filesIn(p) : [p];
  });
}

/** A short hash of the viewer's source: it changes whenever any file the viewer is built from changes. */
export function sourceStamp(dirs: string[] = VIEWER_SOURCES): string {
  const h = createHash('sha256');
  for (const dir of dirs) {
    for (const file of filesIn(dir)) h.update(relative(root, file)).update('\0').update(readFileSync(file)).update('\0');
  }
  return h.digest('hex').slice(0, 16);
}

const STAMP_RE = /^\/\*! roadmap-viewer ([0-9a-f]+) \*\//;

/** The source stamp a bundle was built from, or null for a bundle without one (an old build). */
export function stampOf(bundle: string): string | null {
  return STAMP_RE.exec(bundle)?.[1] ?? null;
}

/** Builds the viewer in memory (nothing is written to disk) and stamps it with the source it came from. */
export async function buildViewer(): Promise<string> {
  const stamp = sourceStamp();
  const out = await build({ configFile: join(here, 'vite.config.ts'), root: here, mode: 'production', logLevel: 'warn', build: { write: false } });
  const outputs = Array.isArray(out) ? out : [out];
  for (const o of outputs) {
    if (!('output' in o)) continue;
    const chunk = o.output.find((x) => x.type === 'chunk' && x.fileName === 'viewer.js');
    if (chunk && chunk.type === 'chunk') return `/*! roadmap-viewer ${stamp} */\n${chunk.code}`;
  }
  throw new Error('The viewer build produced no viewer.js');
}

/** Serves `/viewer.js` in development and writes `viewer.js` into a production build, always from the current source. */
export function viewerPlugin(): Plugin {
  let cached: { stamp: string; code: Promise<string> } | null = null;
  const current = () => {
    const stamp = sourceStamp();
    // Rebuild only when the source changed since the last build; requests during a build share it.
    if (cached?.stamp !== stamp) {
      const code = buildViewer();
      cached = { stamp, code };
      code.catch(() => { if (cached?.code === code) cached = null; });
    }
    return cached.code;
  };
  return {
    name: 'roadmap-viewer',
    configureServer(server) {
      server.middlewares.use('/viewer.js', (_req, res) => {
        current().then((code) => {
          res.setHeader('Content-Type', 'text/javascript');
          res.setHeader('Cache-Control', 'no-store');
          res.end(code);
        }, (e: Error) => {
          res.statusCode = 500;
          res.end(`The viewer could not be built: ${e.message}`);
        });
      });
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'viewer.js', source: await buildViewer() });
    },
  };
}
