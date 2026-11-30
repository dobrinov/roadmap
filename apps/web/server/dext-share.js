// Host adapter for Dext Share sites (https://<slug>.dext.sh). Dext Share signs people in and says who they are
// in the x-dext-principal header; the site's SQLite database is env.SITE. The page reaches this at /__api/backend.
// Bundled with handler.js into the site's backend.js by build-dext-share.mjs.
import { createHandler } from './handler.js';

// Everything a request uses is made for that request: on Dext Sites one request can't use I/O from another.
const schema = { ready: false };

function user(request) {
  let p = {};
  try { p = JSON.parse(request.headers.get('x-dext-principal') || '{}'); } catch { /* no principal */ }
  if (p.kind !== 'user') return null;
  return { email: p.email || 'someone', role: p.role === 'owner' ? 'owner' : p.role === 'viewer' ? 'viewer' : 'editor' };
}

export default {
  async fetch(request, env) {
    const handle = createHandler({
      schema,
      db: {
        async all(sql, params = []) {
          const r = await env.SITE.sql(sql, params);
          return r.rows.map((row) => Object.fromEntries(r.fields.map((f, i) => [f.name, row[i]])));
        },
        async batch(statements) { await env.SITE.batch(statements); },
      },
    });
    return handle(request, user(request));
  },
};
