import { app, safeStorage } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** Small JSON stores in the user's app-data folder. */

export interface Revision {
  id: string;
  at: number;
  author: 'you' | 'claude';
  source: string;
  message: string;
  text: string;
  baseline?: string;
}

export interface StoredSettings {
  theme: 'system' | 'light' | 'dark';
  brand: { name?: string; accent?: string; font?: string };
  logo?: string | null;
  claudeApply?: 'preview' | 'auto';
  recent: string[];
  lastOpen?: string;
  /** The app version whose "What's new" the person has seen. */
  lastSeenVersion?: string;
}

const dir = () => app.getPath('userData');
const settingsFile = () => join(dir(), 'settings.json');
const keyFile = () => join(dir(), 'claude-key.bin');
const historyDir = () => join(dir(), 'history');

function readJson<T>(file: string, fallback: T): T {
  try { return JSON.parse(readFileSync(file, 'utf8')) as T; } catch { return fallback; }
}

/** Write-then-rename so a crash never leaves a half-written file. */
export function writeAtomic(file: string, data: string | Uint8Array) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

export function getSettings(): StoredSettings {
  return { theme: 'system', brand: {}, logo: null, recent: [], ...readJson<Partial<StoredSettings>>(settingsFile(), {}) };
}

export function updateSettings(patch: Partial<StoredSettings>): StoredSettings {
  const next = { ...getSettings(), ...patch };
  mkdirSync(dir(), { recursive: true });
  writeAtomic(settingsFile(), JSON.stringify(next, null, 2));
  return next;
}

export function addRecent(path: string) {
  const s = getSettings();
  updateSettings({ recent: [path, ...s.recent.filter((p) => p !== path)].slice(0, 10), lastOpen: path });
  app.addRecentDocument(path);
}

// The Claude API key is encrypted with the OS keychain (Keychain / DPAPI / libsecret).
export function getApiKey(): string | null {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  if (!existsSync(keyFile())) return null;
  try {
    const raw = readFileSync(keyFile());
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
  } catch {
    return null;
  }
}

export function setApiKey(key: string) {
  if (!key) { rmSync(keyFile(), { force: true }); return; }
  mkdirSync(dir(), { recursive: true });
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : Buffer.from(key, 'utf8');
  writeAtomic(keyFile(), data);
}

// History: one JSON file per plan, keyed by the plan's path.
function historyFile(path: string) {
  const h = createHash('sha1').update(path).digest('hex').slice(0, 16);
  return join(historyDir(), `${basename(path).replace(/[^\w.-]/g, '_')}-${h}.json`);
}

export function getHistory(path: string): Revision[] {
  return readJson<{ path: string; revisions: Revision[] }>(historyFile(path), { path, revisions: [] }).revisions;
}

const MAX_REVISIONS = 500;

export function recordRevision(path: string, text: string, meta: Pick<Revision, 'author' | 'source' | 'message'>): Revision | null {
  const revisions = getHistory(path);
  if (revisions[0]?.text === text) return null;
  const rev: Revision = { id: randomUUID(), at: Date.now(), ...meta, text };
  // Never drop baselines when trimming.
  const next = [rev, ...revisions];
  const kept = next.filter((r, i) => i < MAX_REVISIONS || r.baseline);
  mkdirSync(historyDir(), { recursive: true });
  writeAtomic(historyFile(path), JSON.stringify({ path, revisions: kept }));
  return rev;
}

export function setBaseline(path: string, id: string, name: string | null) {
  const revisions = getHistory(path).map((r) => (r.id === id ? { ...r, baseline: name ?? undefined } : r));
  mkdirSync(historyDir(), { recursive: true });
  writeAtomic(historyFile(path), JSON.stringify({ path, revisions }));
}
