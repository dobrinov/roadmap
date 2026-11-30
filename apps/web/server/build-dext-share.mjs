// Bundles the Dext Share adapter and the server into the single backend.js a Dext Share site runs.
//   node apps/web/server/build-dext-share.mjs <out-file>
import { build } from 'vite';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = resolve(process.argv[2] || 'backend.js');
await build({
  configFile: false,
  logLevel: 'warn',
  build: {
    lib: { entry: resolve(dirname(fileURLToPath(import.meta.url)), 'dext-share.js'), formats: ['es'], fileName: () => basename(out) },
    outDir: dirname(out),
    emptyOutDir: false,
    minify: false,
    target: 'es2022',
  },
});
