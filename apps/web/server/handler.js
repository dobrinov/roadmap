// Roadmap's server: shared plans and their history, for the hosted web version.
// Works on any host. A host adapter (dext-share.js, node.js…) supplies the database and who is signed in;
// the page calls these routes through the address it was built with (VITE_ROADMAP_API, see src/serverPlatform.ts).

const KEEP = 200; // revisions kept per plan, like the desktop and browser versions

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS plans (
     path TEXT PRIMARY KEY, text TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
     updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS revisions (
     id TEXT PRIMARY KEY, path TEXT NOT NULL, at INTEGER NOT NULL, author TEXT NOT NULL, by TEXT,
     source TEXT NOT NULL, message TEXT NOT NULL, text TEXT NOT NULL, baseline TEXT)`,
  `CREATE INDEX IF NOT EXISTS revisions_path_at ON revisions (path, at DESC)`,
];

/**
 * @typedef {{ sql: string, params?: unknown[] }} Statement
 * @typedef {{
 *   all(sql: string, params?: unknown[]): Promise<Record<string, unknown>[]>,
 *   batch(statements: Statement[]): Promise<void>,
 * }} Database  SQLite-flavoured SQL; `batch` runs its statements in one transaction.
 * @typedef {{ email: string, role: 'owner' | 'editor' | 'viewer' }} User
 */

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (status, error, message, extra = {}) => json({ error, message, ...extra }, status);

const PLAN_NAME = /^[^/\\\0]{1,120}\.(roadmap|planspace|plan|gantt|ganttspace)$/;
const READ_ONLY = 'You can look at these plans but not change them.';

/** Adds a revision unless it repeats the latest one, and trims the oldest past KEEP. */
function revisionStatements(path, text, meta, by, at) {
  return [
    {
      sql: `INSERT INTO revisions (id, path, at, author, by, source, message, text)
            SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
            WHERE COALESCE((SELECT text FROM revisions WHERE path = ?2 ORDER BY at DESC LIMIT 1), '') <> ?8
               OR NOT EXISTS (SELECT 1 FROM revisions WHERE path = ?2)`,
      params: [crypto.randomUUID(), path, at, meta.author === 'claude' ? 'claude' : 'you', by,
        String(meta.source || 'editor').slice(0, 40), String(meta.message || '').slice(0, 500), text],
    },
    {
      sql: `DELETE FROM revisions WHERE path = ?1 AND baseline IS NULL AND id NOT IN
              (SELECT id FROM revisions WHERE path = ?1 ORDER BY at DESC LIMIT ${KEEP})`,
      params: [path],
    },
  ];
}

/**
 * @param {{ db: Database, schema?: { ready: boolean } }} options  `schema` remembers that the tables exist; a host that
 *   makes a handler per request passes the same object each time so the tables are set up once.
 * @returns {(request: Request, user: User | null, route?: { path: string, loginUrl?: string }) => Promise<Response>}
 *   `route.path` is the request's path below the API's address (default: the URL's whole path).
 *   Without a user the answer is 401, with `loginUrl` for the page to send the person to.
 */
export function createHandler({ db, schema = { ready: false } }) {
  // A flag, never a shared promise: on hosts like Dext Sites a request can't wait on work another request started
  // (it hangs). Requests that arrive together before the flag is set each run the CREATE … IF NOT EXISTS; that's harmless.
  const ensureSchema = async () => {
    if (schema.ready) return;
    await db.batch(SCHEMA.map((sql) => ({ sql })));
    schema.ready = true;
  };

  return async function handle(request, user, route = {}) {
    if (!user) return fail(401, 'sign_in_required', 'Sign in to see the roadmap.', route.loginUrl ? { login_url: route.loginUrl } : {});
    const by = user.email || 'someone';
    const readOnly = user.role === 'viewer';

    await ensureSchema();
    const url = new URL(request.url);
    const path0 = route.path ?? url.pathname;
    const key = `${request.method} ${path0.replace(/\/+$/, '') || '/'}`;
    const body = request.method === 'GET' ? {} : await request.json().catch(() => ({}));
    const now = Date.now();

    switch (key) {
      case 'GET /me':
        return json({ email: by, readOnly });

      // Every plan, with its version so the page can tell when someone else changed one.
      case 'GET /files':
        return json({ files: await db.all('SELECT path, version, updated_at, updated_by FROM plans ORDER BY updated_at DESC') });

      case 'GET /file': {
        const path = url.searchParams.get('path') || '';
        const [plan] = await db.all('SELECT path, text, version, updated_at, updated_by FROM plans WHERE path = ?1', [path]);
        return plan ? json(plan) : fail(404, 'not_found', `${path} isn’t here.`);
      }

      // A new plan: never replaces one that exists; "-2", "-3"… is added to the name instead.
      case 'POST /create': {
        if (readOnly) return fail(403, 'read_only', READ_ONLY);
        const { name, text, meta } = body;
        if (typeof name !== 'string' || !PLAN_NAME.test(name) || typeof text !== 'string') {
          return fail(400, 'bad_request', 'A plan needs a file name ending in .roadmap or .planspace, and its text.');
        }
        const taken = new Set((await db.all('SELECT path FROM plans')).map((p) => p.path));
        let path = name;
        for (let n = 2; taken.has(path); n++) path = name.replace(/\.(roadmap|(plan|gantt)(space)?)$/, `-${n}.$1`);
        await db.batch([
          { sql: 'INSERT INTO plans (path, text, version, updated_at, updated_by) VALUES (?1, ?2, 1, ?3, ?4)', params: [path, text, now, by] },
          ...revisionStatements(path, text, meta || { author: 'you', source: 'new', message: 'Created the plan' }, by, now),
        ]);
        return json({ path, text, version: 1 }, 201);
      }

      case 'POST /save': {
        if (readOnly) return fail(403, 'read_only', READ_ONLY);
        const { path, text, meta } = body;
        if (typeof path !== 'string' || !PLAN_NAME.test(path) || typeof text !== 'string') {
          return fail(400, 'bad_request', 'Saving needs the plan’s path and its text.');
        }
        await db.batch([
          {
            sql: `INSERT INTO plans (path, text, version, updated_at, updated_by) VALUES (?1, ?2, 1, ?3, ?4)
                  ON CONFLICT (path) DO UPDATE SET text = ?2, version = version + 1, updated_at = ?3, updated_by = ?4
                  WHERE plans.text <> ?2`,
            params: [path, text, now, by],
          },
          ...revisionStatements(path, text, meta || {}, by, now),
        ]);
        const [plan] = await db.all('SELECT version FROM plans WHERE path = ?1', [path]);
        return json({ path, version: plan.version });
      }

      case 'GET /history': {
        const path = url.searchParams.get('path') || '';
        const rows = await db.all(
          'SELECT id, at, author, by, source, message, text, baseline FROM revisions WHERE path = ?1 ORDER BY at DESC LIMIT ?2',
          [path, KEEP],
        );
        return json({ revisions: rows.map((x) => ({ ...x, baseline: x.baseline ?? undefined })) });
      }

      case 'POST /baseline': {
        if (readOnly) return fail(403, 'read_only', READ_ONLY);
        const { path, id, name } = body;
        await db.batch([{ sql: 'UPDATE revisions SET baseline = ?1 WHERE path = ?2 AND id = ?3', params: [name || null, path, id] }]);
        return json({ ok: true });
      }

      // Removes a plan and its history. The owner only: the app has no delete button.
      case 'POST /delete': {
        if (user.role !== 'owner') return fail(403, 'forbidden', 'Only the owner can delete a plan.');
        const { path } = body;
        await db.batch([
          { sql: 'DELETE FROM revisions WHERE path = ?1', params: [path] },
          { sql: 'DELETE FROM plans WHERE path = ?1', params: [path] },
        ]);
        return json({ ok: true });
      }

      default:
        return fail(404, 'not_found', `No route ${key}.`);
    }
  };
}
