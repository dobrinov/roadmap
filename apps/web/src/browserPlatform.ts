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

function files(): Record<string, string> {
  const f = read<Record<string, string>>(FILES, {});
  for (const [name, text] of Object.entries(SAMPLE_COMPANY)) if (f[name] === undefined) f[name] = text;
  return f;
}

function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.click();
  });
}
const pickFile = async (accept: string) => (await pickFiles(accept))[0] ?? null;

/** Stored "files" are a flat namespace here, so a relative path is just its last part. */
const linked = (ref: string) => ref.replace(/^(\.\/)+/, '').split('/').pop()!;

function download(name: string, data: string | Uint8Array, type: string) {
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
      const f = await pickFile('.plan,.planspace,.gantt,.ganttspace,text/plain');
      if (!f) return null;
      const text = await f.text();
      const all = files();
      all[f.name] = text;
      write(FILES, all);
      record(f.name, text, { author: 'you', source: 'file', message: 'Opened' });
      localStorage.setItem('gantt:last', f.name);
      return { path: f.name, name: f.name, text };
    },
    async restore() {
      const last = localStorage.getItem('gantt:last');
      return last && files()[last] !== undefined ? this.readFile(last) : null;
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
      for (let n = 2; all[path] !== undefined; n++) path = name.replace(/\.((plan|gantt)(space)?)$/, `-${n}.$1`);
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
      const picked = await pickFiles('.plan,.gantt,text/plain', true);
      const all = files();
      for (const f of picked) all[f.name] = await f.text();
      write(FILES, all);
      return picked.map((f) => ({ path: f.name, name: f.name, title: parse(all[f.name]!).title }));
    },
    async createSpace() {
      // Every plan stored in this browser becomes a team.
      const all = files();
      const plans = Object.keys(all).filter((p) => /\.(plan|gantt)$/.test(p));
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
      const res = await fetch('/viewer.js');
      if (!res.ok) throw new Error('Build the viewer first: pnpm --filter @gantt/viewer build');
      return res.text();
    },
    async getSettings(): Promise<Settings> {
      return { theme: 'system', brand: {}, logo: null, ...read<Partial<Settings>>(SETTINGS, {}), hasApiKey: false };
    },
    async setSettings(patch) {
      const next = { ...read<Partial<Settings>>(SETTINGS, {}), ...patch };
      write(SETTINGS, next);
      return { theme: 'system', brand: {}, logo: null, ...next, hasApiKey: false } as Settings;
    },
    async setApiKey() { return this.getSettings(); },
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
