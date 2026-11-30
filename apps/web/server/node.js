// Host adapter for running Roadmap on your own server with Node (22.5 or later): serves the built app (dist/)
// and the API at /api, keeping plans in a SQLite file.
//
//   pnpm --filter @gantt/web build:server     builds dist/ for this server (VITE_ROADMAP_API=/api)
//   node apps/web/server/node.js              then open http://localhost:8080
//
// Settings (environment variables):
//   PORT            default 8080
//   ROADMAP_DB      the SQLite file, default ./roadmap.db
//   ROADMAP_USER_HEADER  a header your sign-in proxy sets to the person's email (e.g. X-Forwarded-Email from
//                   oauth2-proxy). Without it, everyone is one person, ROADMAP_USER (default "you"): fine on your
//                   own computer, not on a shared server.
//   ROADMAP_OWNERS  comma-separated emails who may delete plans
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler } from './handler.js';
import { sqliteDb } from './sqlite.js';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const PORT = Number(process.env.PORT || 8080);
const sqlite = new DatabaseSync(process.env.ROADMAP_DB || 'roadmap.db');
const owners = new Set((process.env.ROADMAP_OWNERS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));

const handle = createHandler({ db: sqliteDb(sqlite) });

function user(req) {
  const header = process.env.ROADMAP_USER_HEADER;
  const email = header ? req.headers[header.toLowerCase()] : process.env.ROADMAP_USER || 'you';
  if (!email || Array.isArray(email)) return null;
  return { email, role: !header || owners.has(email.toLowerCase()) ? 'owner' : 'editor' };
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
      const r = await handle(request, user(req), { path: url.pathname.slice(4) || '/' });
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    // The app: a file from dist/, or index.html for anything else.
    let file = join(DIST, normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(DIST) || !(await stat(file).then((s) => s.isFile(), () => false))) file = join(DIST, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(await readFile(file));
  } catch (e) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(String(e?.message || e));
  }
}).listen(PORT, () => console.log(`Roadmap on http://localhost:${PORT}`));
