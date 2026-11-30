import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHandler } from './handler.js';
import { sqliteDb } from './sqlite.js';

const ann = { email: 'ann@example.com', role: 'editor' };
const bob = { email: 'bob@example.com', role: 'viewer' };

function server() {
  const handle = createHandler({ db: sqliteDb(new DatabaseSync(':memory:')) });
  return async (user, method, path, body) => {
    const r = await handle(new Request(`http://x/api${path}`, { method, body: body && JSON.stringify(body) }), user, { path: path.split('?')[0] });
    return { status: r.status, body: await r.json() };
  };
}

test('asks to sign in without a user', async () => {
  const handle = createHandler({ db: sqliteDb(new DatabaseSync(':memory:')) });
  const r = await handle(new Request('http://x/files'), null, { loginUrl: '/login' });
  assert.equal(r.status, 401);
  assert.equal((await r.json()).login_url, '/login');
});

test('creates, saves, lists and keeps history', async () => {
  const api = server();
  assert.equal((await api(ann, 'POST', '/create', { name: 'team.roadmap', text: 'plan "A"' })).body.version, 1);
  assert.equal((await api(ann, 'POST', '/create', { name: 'team.roadmap', text: 'plan "B"' })).body.path, 'team-2.roadmap');
  assert.equal((await api(ann, 'POST', '/save', { path: 'team.roadmap', text: 'plan "A2"', meta: { author: 'claude', message: 'Moved GA' } })).body.version, 2);
  // Saving the same text again changes nothing.
  assert.equal((await api(ann, 'POST', '/save', { path: 'team.roadmap', text: 'plan "A2"' })).body.version, 2);
  const file = await api(ann, 'GET', '/file?path=team.roadmap');
  assert.equal(file.body.text, 'plan "A2"');
  const { files } = (await api(ann, 'GET', '/files')).body;
  assert.deepEqual(files.map((f) => f.path).sort(), ['team-2.roadmap', 'team.roadmap']);
  const { revisions } = (await api(ann, 'GET', '/history?path=team.roadmap')).body;
  assert.equal(revisions.length, 2);
  assert.equal(revisions[0].author, 'claude');
  assert.equal(revisions[0].by, 'ann@example.com');
  assert.equal((await api(ann, 'POST', '/baseline', { path: 'team.roadmap', id: revisions[1].id, name: 'Q1' })).status, 200);
  assert.equal((await api(ann, 'GET', '/history?path=team.roadmap')).body.revisions[1].baseline, 'Q1');
});

test('viewers read but do not change; only owners delete', async () => {
  const api = server();
  await api(ann, 'POST', '/create', { name: 'team.roadmap', text: 'plan "A"' });
  assert.equal((await api(bob, 'GET', '/file?path=team.roadmap')).status, 200);
  assert.equal((await api(bob, 'POST', '/save', { path: 'team.roadmap', text: 'x' })).status, 403);
  assert.equal((await api(ann, 'POST', '/delete', { path: 'team.roadmap' })).status, 403);
  assert.equal((await api({ ...ann, role: 'owner' }, 'POST', '/delete', { path: 'team.roadmap' })).status, 200);
  assert.equal((await api(ann, 'GET', '/file?path=team.roadmap')).status, 404);
});

test('refuses bad names', async () => {
  const api = server();
  assert.equal((await api(ann, 'POST', '/create', { name: '../x.roadmap', text: '' })).status, 400);
  assert.equal((await api(ann, 'POST', '/create', { name: 'x.txt', text: '' })).status, 400);
});

test('requests arriving together on a fresh server each finish', async () => {
  // Each request gets its own handler, as on Dext Sites, sharing only the schema flag.
  const db = sqliteDb(new DatabaseSync(':memory:'));
  const schema = { ready: false };
  const call = (path) => createHandler({ db, schema })(new Request(`http://x${path}`), ann, { path: path.split('?')[0] });
  const rs = await Promise.all([call('/files'), call('/me'), call('/file?path=a.roadmap')]);
  assert.deepEqual(rs.map((r) => r.status), [200, 200, 404]);
  assert.equal(schema.ready, true);
});
