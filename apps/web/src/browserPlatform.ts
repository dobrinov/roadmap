import { SAMPLE_COMPANY, newSpaceText, parse, teamIdFor } from '@gantt/core';
import changelog from '../../../CHANGELOG.md?raw';
import type { AgentResult, ExportKind, PlanFile, Platform, Revision, SaveMeta, Settings } from '@gantt/ui';

/**
 * Browser implementation of the Platform used for local development and as
 * the starting point for the hosted web version. Files and history live in
 * localStorage; a hosted version swaps this for an API.
 */
const FILES = 'gantt:files';
const HISTORY = 'gantt:history:';
const SETTINGS = 'gantt:settings';

function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

// The example files as they were last seeded, so newer examples can replace
// them, but only while nobody has edited them.
const SEEDED = 'gantt:seeded';

function files(): Record<string, string> {
  const f = read<Record<string, string>>(FILES, {});
  const seeded = read<Record<string, string> | null>(SEEDED, null);
  let changed = false;
  for (const [name, text] of Object.entries(SAMPLE_COMPANY)) {
    // Before seeds were recorded (seeded === null) the examples are taken as unedited.
    const untouched = f[name] === undefined || seeded === null || f[name] === seeded[name];
    if (untouched && f[name] !== text) { f[name] = text; changed = true; }
  }
  // Example files from an older example that nobody edited go away with it.
  for (const name of Object.keys(seeded ?? {})) {
    if (SAMPLE_COMPANY[name] === undefined && f[name] === seeded![name]) { delete f[name]; changed = true; }
  }
  if (renamePaymentsPlan(f)) changed = true;
  if (calmColours(f)) changed = true;
  if (workReleaseColours(f)) changed = true;
  if (changed) write(FILES, f);
  if (changed || seeded === null) write(SEEDED, SAMPLE_COMPANY);
  return f;
}

/**
 * One-time fix for the old payments example kept in the browser: it is the plan for the
 * Payments project, not a half-year roadmap. Renames it to "Payments", drops the range
 * that pinned it to H2, and moves it (and its history) to payments.plan.
 */
function renamePaymentsPlan(f: Record<string, string>): boolean {
  const OLD = 'payments-h2.plan';
  const NEW = 'payments.plan';
  const text = f[OLD];
  if (text === undefined || !/^plan "Payments roadmap — H2"[ \t]*$/m.test(text) || f[NEW] !== undefined) return false;
  f[NEW] = text.replace(/^plan "Payments roadmap — H2"[ \t]*$/m, 'plan "Payments"').replace(/^range [^\n]*\n/m, '');
  delete f[OLD];
  try {
    const h = localStorage.getItem(HISTORY + OLD);
    if (h !== null) { localStorage.setItem(HISTORY + NEW, h); localStorage.removeItem(HISTORY + OLD); }
    if (localStorage.getItem('gantt:last') === OLD) localStorage.setItem('gantt:last', NEW);
  } catch { /* blocked storage */ }
  // Company views that list it follow the new name.
  for (const [name, t] of Object.entries(f)) {
    if (name.endsWith('space') && t.includes(OLD)) f[name] = t.split(OLD).join(NEW);
  }
  record(NEW, f[NEW], { author: 'you', source: 'file', message: 'Renamed to Payments; no longer limited to H2' });
  return true;
}

/**
 * One-time move to calm phase colours in plans kept in the browser: amber reads as a warning and red
 * as a problem, so Beta-like phases become teal and external waits indigo. A phase that was already
 * teal moves to violet (or purple) so the two don't clash. Each changed plan gets a history entry.
 */
function calmColours(f: Record<string, string>): boolean {
  const DONE = 'gantt:calm-colours';
  try { if (localStorage.getItem(DONE)) return false; localStorage.setItem(DONE, '1'); } catch { return false; }
  let changed = false;
  for (const [name, text] of Object.entries(f)) {
    if (!/\.(roadmap|plan)$/.test(name)) continue;
    const lines = text.split('\n');
    const phase = (l: string) => /^phase\s+(\S+)\s+"[^"]*"\s+(\S+)\s+(\S+)/.exec(l);
    const colours = new Set(lines.map(phase).filter(Boolean).map((m) => m![2]));
    const free = ['violet', 'purple', 'blue'].find((c) => !colours.has(c)) ?? 'violet';
    let touched = false;
    const next = lines.map((l) => {
      const m = phase(l);
      if (!m) return l;
      const [, id, colour, style] = m;
      const swap = (to: string) => { touched = true; return l.replace(new RegExp(`(^phase\\s+\\S+\\s+"[^"]*"\\s+)${colour}(\\s)`), `$1${to}$2`); };
      if (colour === 'amber' && style !== 'milestone') return swap('teal');
      if (colour === 'red' && style === 'hatched') return swap('indigo');
      // Something already teal makes way for the new teal phases.
      if (colour === 'teal' && lines.some((x) => { const n = phase(x); return n && n[2] === 'amber' && n[3] !== 'milestone'; }) && id !== 'wait') return swap(free);
      return l;
    });
    if (!touched) continue;
    f[name] = next.join('\n');
    record(name, f[name], { author: 'you', source: 'file', message: 'Calmer colours: Beta-like phases teal, external waits indigo' });
    changed = true;
  }
  return changed;
}

/** One-time move to colours with meaning in plans kept in the browser: work phases blue, release phases green. */
function workReleaseColours(f: Record<string, string>): boolean {
  const DONE = 'gantt:work-release-colours';
  try { if (localStorage.getItem(DONE)) return false; localStorage.setItem(DONE, '1'); } catch { return false; }
  const WORK = new Set(['spike', 'discovery', 'design', 'build', 'scope', 'explore', 'prep', 'plan']);
  const RELEASE = new Set(['beta', 'pilot', 'rollout', 'ga', 'launch', 'live', 'release', 'ship']);
  let changed = false;
  for (const [name, text] of Object.entries(f)) {
    if (!/\.(roadmap|plan)$/.test(name)) continue;
    let touched = false;
    const next = text.split('\n').map((l) => {
      const m = /^(phase\s+(\S+)\s+"([^"]*)"\s+)(\S+)(\s.*)$/.exec(l);
      if (!m) return l;
      const key = (RELEASE.has(m[2]!) || RELEASE.has(m[3]!.toLowerCase())) ? 'green' : (WORK.has(m[2]!) || WORK.has(m[3]!.toLowerCase())) ? 'blue' : null;
      if (!key || m[4] === key) return l;
      touched = true;
      return `${m[1]}${key}${m[5]}`;
    });
    if (!touched) continue;
    f[name] = next.join('\n');
    record(name, f[name], { author: 'you', source: 'file', message: 'Colours with meaning: work phases blue, release phases green' });
    changed = true;
  }
  return changed;
}

export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.click();
  });
}
export const pickFile = async (accept: string) => (await pickFiles(accept))[0] ?? null;

const PLAN_FILE = /\.(roadmap|planspace|plan|gantt|ganttspace)$/i;
const TEXT_FILE = /\.(txt|md|text)$/i;

/**
 * Picks plan files from this computer. The picker isn't filtered: macOS doesn't know .roadmap or .plan as file
 * types, so a filter greys those files out in some browsers. Plain-text files come in as .roadmap; anything
 * else is refused with a message.
 */
export async function pickPlanFiles(multiple = false): Promise<Array<{ name: string; text: string }>> {
  const picked = await pickFiles('', multiple);
  const out = [];
  for (const f of picked) {
    if (!PLAN_FILE.test(f.name) && !TEXT_FILE.test(f.name)) {
      throw new Error(`${f.name} isn’t a plan. Choose a .roadmap, .plan or .planspace file.`);
    }
    const text = await f.text();
    if (text.includes('\0')) throw new Error(`${f.name} isn’t a text file, so it can’t be a plan.`);
    out.push({ name: PLAN_FILE.test(f.name) ? f.name : f.name.replace(TEXT_FILE, '.roadmap'), text });
  }
  return out;
}

/** Stored "files" are a flat namespace here, so a relative path is just its last part. */
const linked = (ref: string) => ref.replace(/^(\.\/)+/, '').split('/').pop()!;

export function download(name: string, data: string | Uint8Array, type: string) {
  const blob = new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function record(path: string, text: string, meta: SaveMeta) {
  const h = read<Revision[]>(HISTORY + path, []);
  if (h[0]?.text === text) return;
  h.unshift({ id: crypto.randomUUID(), at: Date.now(), ...meta, text });
  write(HISTORY + path, h.slice(0, 200));
}

export function createBrowserPlatform(): Platform {
  const listeners = new Set<(c: Parameters<Parameters<Platform['onCommand']>[0]>[0]) => void>();
  return {
    kind: 'web',
    async openFile() {
      const [f] = await pickPlanFiles();
      if (!f) return null;
      const { name, text } = f;
      const all = files();
      all[name] = text;
      write(FILES, all);
      record(name, text, { author: 'you', source: 'file', message: 'Opened' });
      localStorage.setItem('gantt:last', name);
      return { path: name, name, text };
    },
    async restore() {
      const last = localStorage.getItem('gantt:last');
      return last && files()[last] !== undefined ? this.readFile(last) : null;
    },
    async peekFile(path) {
      const text = files()[path];
      if (text === undefined) throw new Error(`${path} is not in this browser's files`);
      return text;
    },
    async readFile(path) {
      localStorage.setItem('gantt:last', path);
      const text = files()[path];
      if (text === undefined) throw new Error(`${path} is gone`);
      if (!read<Revision[]>(HISTORY + path, []).length) record(path, text, { author: 'you', source: 'file', message: 'First version' });
      return { path, name: path, text };
    },
    async createFile(name, text) {
      const all = files();
      let path = name;
      for (let n = 2; all[path] !== undefined; n++) path = name.replace(/\.(roadmap|(plan|gantt)(space)?)$/, `-${n}.$1`);
      all[path] = text;
      write(FILES, all);
      record(path, text, { author: 'you', source: 'new', message: 'Created the plan' });
      localStorage.setItem('gantt:last', path);
      return { path, name: path, text };
    },
    async saveFile(path, text, meta) {
      const all = files();
      all[path] = text;
      write(FILES, all);
      record(path, text, meta);
    },
    async recent() {
      return Object.keys(files()).map((p) => ({ path: p, name: p }));
    },
    async readLinked(_from, ref) {
      const path = linked(ref);
      const text = files()[path];
      if (text === undefined) throw new Error(`${ref} is not in this browser's files`);
      return { path, name: path, text };
    },
    async pickPlans() {
      const picked = await pickPlanFiles(true);
      const all = files();
      for (const f of picked) all[f.name] = f.text;
      write(FILES, all);
      return picked.map((f) => ({ path: f.name, name: f.name, title: parse(all[f.name]!).title }));
    },
    async createSpace() {
      // Every plan stored in this browser becomes a team.
      const all = files();
      const plans = Object.keys(all).filter((p) => /\.(roadmap|plan|gantt)$/.test(p));
      const taken: string[] = [];
      const teams = plans.map((p) => { const id = teamIdFor(p, taken); taken.push(id); return { id, path: p, name: parse(all[p]!).title }; });
      return this.createFile('company.planspace', newSpaceText('Company roadmap', teams));
    },
    onExternalChange() { return () => {}; },
    onCommand(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    watch() {},
    async history(path) { return read<Revision[]>(HISTORY + path, []); },
    async setBaseline(path, id, name) {
      const h = read<Revision[]>(HISTORY + path, []).map((r) => (r.id === id ? { ...r, baseline: name ?? undefined } : r));
      write(HISTORY + path, h);
    },
    async resolveAsset(_path, ref) {
      return /^(data:|https?:)/.test(ref) ? ref : null;
    },
    async pickLogo() {
      const f = await pickFile('image/*');
      if (!f) return null;
      return await new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.readAsDataURL(f);
      });
    },
    async pickPhoto() {
      // Kept in the plan itself (there's no folder beside it here), so it's made small first.
      const f = await pickFile('image/*');
      return f ? await smallPhoto(f) : null;
    },
    async askClaude(): Promise<AgentResult> {
      return { ok: false, summary: '', error: 'Claude runs in the desktop app for now. The hosted version will add it here.' };
    },
    cancelClaude() {},
    async saveExport(name, kind: ExportKind, data) {
      const type = { svg: 'image/svg+xml', png: 'image/png', html: 'text/html', js: 'text/javascript', plan: 'text/plain' }[kind];
      download(name, data, type);
      return true;
    },
    async viewerScript() {
      // Served by viewerPlugin (apps/viewer/bundle.ts) from the current source; never reuse a cached old copy.
      const res = await fetch('/viewer.js', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`The viewer for HTML exports is missing: ${await res.text()}`);
      return res.text();
    },
    async getSettings(): Promise<Settings> {
      return { theme: 'system', brand: {}, logo: null, ...read<Partial<Settings>>(SETTINGS, {}), claude: { state: 'unavailable' } };
    },
    async setSettings(patch) {
      const next = { ...read<Partial<Settings>>(SETTINGS, {}), ...patch };
      write(SETTINGS, next);
      return { theme: 'system', brand: {}, logo: null, ...next, claude: { state: 'unavailable' } } as Settings;
    },
    async checkClaude() { return this.getSettings(); },
    async signInClaude() {},
    async appInfo() {
      // The hosted version updates itself on reload; "What's new" still tells people what changed.
      const version = /^## (\d+\.\d+\.\d+)/m.exec(changelog)?.[1] ?? '0.0.0';
      return { version, previousVersion: localStorage.getItem('gantt:seen'), changelog };
    },
    markSeen(version) { try { localStorage.setItem('gantt:seen', version); } catch { /* blocked storage */ } },
    async updateState() { return { kind: 'unsupported' as const }; },
    onUpdate() { return () => {}; },
    checkForUpdates() {},
    installUpdate() { location.reload(); },
    setFullscreen(on) {
      if (on) document.documentElement.requestFullscreen?.().catch(() => {});
      else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    },
  } satisfies Platform;
}

export type { PlanFile };

/** A photo as a small square JPEG data URL (a few kB), so it can live in the plan file. */
async function smallPhoto(f: File, size = 160): Promise<string> {
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    c.getContext('2d')!.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}
