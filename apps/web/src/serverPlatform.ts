import { newSpaceText, parse, teamIdFor } from '@gantt/core';
import { type PlanFile, type Platform, type Revision, decodeLinkView, encodeLinkView, isZoom } from '@gantt/ui';
import { createBrowserPlatform, pickPlanFiles } from './browserPlatform';

/**
 * The hosted version: plans and their history live on a server (apps/web/server), so everyone with
 * access sees and edits the same plans. Works with any host that runs that server; `apiBase` is
 * where its routes are. Per-person things (theme, branding defaults, the last plan open) stay in the browser.
 */

const LAST = 'gantt:server:last';
/** The address names the open plan, so it can be copied and shared: https://host/?plan=payments.roadmap */
const PARAM = 'plan';
/** `&view=…` on a plan's link: the page, zoom, board, open groups and filters it opens with (see encodeLinkView). */
const VIEW = 'view';
/** `&zoom=day|week|month|quarter|year`: how links were shared before they carried the whole view. Still read. */
const ZOOM = 'zoom';
const POLL_MS = 20_000;

class ServerError extends Error {}

let apiBase = '/api';

async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${apiBase}${path}`, {
    method: init?.method ?? (init?.body ? 'POST' : 'GET'),
    credentials: 'same-origin',
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.login_url) {
    location.href = data.login_url;
    throw new ServerError('Signing in…');
  }
  if (!res.ok) throw new ServerError(data.message ?? `The roadmap server answered ${res.status}.`);
  return data as T;
}

const enc = encodeURIComponent;
const remember = (path: string) => { try { localStorage.setItem(LAST, path); } catch { /* blocked storage */ } };

/** "jane.doe@example.com" → "Jane Doe". */
function displayName(email: string): string {
  return email.split('@')[0]!.split(/[._-]+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
}

type Plan = { path: string; text: string; version: number; updated_at?: number; updated_by?: string };
type Listing = { path: string; version: number };

export function createServerPlatform(options: { apiBase: string }): Platform {
  apiBase = options.apiBase.replace(/\/+$/, '');
  const base = createBrowserPlatform();
  let me: string | null = null;
  const meReady = api<{ email: string }>('/me').then((r) => { me = r.email; }).catch(() => {});

  // Someone else's changes reach an open plan by polling the versions of the plans being watched.
  const seen = new Map<string, number>();
  const changeListeners = new Set<(f: PlanFile) => void>();
  let watched: string[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;

  async function poll() {
    if (document.hidden || !watched.length || !changeListeners.size) return;
    const { files } = await api<{ files: Listing[] }>('/files').catch(() => ({ files: [] as Listing[] }));
    for (const f of files) {
      if (!watched.includes(f.path)) continue;
      const known = seen.get(f.path);
      if (known === undefined || f.version <= known) continue;
      const plan = await api<Plan>(`/file?path=${enc(f.path)}`).catch(() => null);
      if (!plan) continue;
      seen.set(plan.path, plan.version);
      for (const cb of changeListeners) cb({ path: plan.path, name: plan.path, text: plan.text });
    }
  }

  const loaded = (p: Plan): PlanFile => {
    seen.set(p.path, p.version);
    return { path: p.path, name: p.path, text: p.text };
  };
  const linked = (ref: string) => ref.replace(/^(\.\/)+/, '').split('/').pop()!;

  /**
   * Brings a plan from this computer onto the server. When a plan with the same name is already here:
   * - the file is it, or an earlier version of it (opened again after editing it here): that plan opens, with its latest changes;
   * - the file is different (updated on this computer): the person chooses to replace the plan here with it, as a new
   *   version (the one it replaces stays in History), or to keep both, which adds the file as a "-2" copy.
   */
  const same = (a: string, b: string) => a.replace(/\r\n/g, '\n').trimEnd() === b.replace(/\r\n/g, '\n').trimEnd();
  async function bringIn(name: string, text: string): Promise<PlanFile | null> {
    const here = await api<Plan>(`/file?path=${enc(name)}`).catch(() => null);
    if (here) {
      const earlier = same(here.text, text)
        || (await api<{ revisions: Revision[] }>(`/history?path=${enc(name)}`).catch(() => ({ revisions: [] }))).revisions.some((r) => same(r.text, text));
      if (earlier) { remember(here.path); return loaded(here); }
      await meReady;
      const other = here.updated_by && here.updated_by !== me
        ? ` It was last changed here by ${displayName(here.updated_by)}${here.updated_at ? ` on ${new Date(here.updated_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}; replacing it drops those changes from the plan.`
        : '';
      const replace = confirm(`${name} is already here. Replace it with the file from your computer?${other}\n\nThe version here stays in History, so you can go back to it. Cancel keeps both: the file is added as a copy.`);
      if (replace) {
        const r = await api<{ version: number }>('/save', { body: { path: here.path, text, meta: { author: 'you', source: 'file', message: 'Replaced with the file from my computer' } } });
        remember(here.path);
        return loaded({ ...here, text, version: r.version });
      }
    }
    return platform.createFile(name, text);
  }

  const platform: Platform = {
    ...base,

    async openFile() {
      // Bring a plan file from this computer onto the server.
      const [f] = await pickPlanFiles();
      if (!f) return null;
      return bringIn(f.name, f.text);
    },
    async restore() {
      // A link to a plan opens that plan; a link to one that's gone opens the start page.
      const asked = new URL(location.href).searchParams.get(PARAM);
      if (asked) {
        const plan = await api<Plan>(`/file?path=${enc(asked)}`).catch(() => null);
        if (plan) { remember(plan.path); return loaded(plan); }
        platform.showing!(null);
        return null;
      }
      let last: string | null = null;
      try { last = localStorage.getItem(LAST); } catch { /* blocked storage */ }
      const { files } = await api<{ files: Listing[] }>('/files');
      // The last plan this person had open, or else the one changed most recently.
      const path = files.find((f) => f.path === last)?.path ?? files[0]?.path;
      return path ? this.readFile(path) : null;
    },
    async peekFile(path) {
      return (await api<Plan>(`/file?path=${enc(path)}`)).text;
    },
    async readFile(path) {
      const plan = await api<Plan>(`/file?path=${enc(path)}`);
      remember(plan.path);
      return loaded(plan);
    },
    async createFile(name, text) {
      const plan = await api<Plan>('/create', { body: { name, text, meta: { author: 'you', source: 'new', message: 'Created the plan' } } });
      remember(plan.path);
      return loaded(plan);
    },
    async saveFile(path, text, meta) {
      const r = await api<{ version: number }>('/save', { body: { path, text, meta } });
      seen.set(path, r.version);
    },
    async recent() {
      const { files } = await api<{ files: Listing[] }>('/files');
      return files.map((f) => ({ path: f.path, name: f.path }));
    },
    async readLinked(_from, ref) {
      return this.readFile(linked(ref));
    },
    async pickPlans() {
      const picked = await pickPlanFiles(true);
      const out = [];
      for (const f of picked) {
        const plan = await bringIn(f.name, f.text);
        if (plan) out.push({ path: plan.path, name: plan.path, title: parse(plan.text).title });
      }
      return out;
    },
    async createSpace() {
      // Every plan on the server becomes a team.
      const { files } = await api<{ files: Listing[] }>('/files');
      const plans = files.map((f) => f.path).filter((p) => /\.(roadmap|plan|gantt)$/.test(p));
      const taken: string[] = [];
      const teams = [];
      for (const p of plans) {
        const id = teamIdFor(p, taken);
        taken.push(id);
        teams.push({ id, path: p, name: parse(await this.peekFile(p)).title });
      }
      return this.createFile('company.planspace', newSpaceText('Company roadmap', teams));
    },

    showing(path) {
      const url = new URL(location.href);
      if (path) url.searchParams.set(PARAM, path); else url.searchParams.delete(PARAM);
      if (url.href !== location.href) history.replaceState(history.state, '', url);
    },
    planLink(path, view) {
      const url = new URL(location.origin + location.pathname);
      url.searchParams.set(PARAM, path);
      if (view) url.searchParams.set(VIEW, encodeLinkView(view));
      return url.href;
    },
    linkedView() {
      // Read once: after that the address bar names just the plan, and the view is the person's to change.
      const url = new URL(location.href);
      const v = url.searchParams.get(VIEW), z = url.searchParams.get(ZOOM);
      if (v === null && z === null) return null;
      url.searchParams.delete(VIEW);
      url.searchParams.delete(ZOOM);
      history.replaceState(history.state, '', url);
      if (v !== null) return decodeLinkView(v);
      return isZoom(z) ? { zoom: z } : null;
    },

    onExternalChange(cb) {
      changeListeners.add(cb);
      return () => changeListeners.delete(cb);
    },
    watch(paths) {
      watched = paths === null ? [] : Array.isArray(paths) ? paths : [paths];
      if (watched.length && !timer) timer = setInterval(() => void poll(), POLL_MS);
      if (!watched.length && timer) { clearInterval(timer); timer = null; }
    },

    async history(path) {
      await meReady;
      const { revisions } = await api<{ revisions: Array<Revision & { by?: string | null }> }>(`/history?path=${enc(path)}`);
      // Changes made by other people carry their name; yours stay "you".
      return revisions.map(({ by, ...r }) => (by && by !== me ? { ...r, by: displayName(by) } : r));
    },
    async setBaseline(path, id, name) {
      await api('/baseline', { body: { path, id, name } });
    },

    async viewerScript() {
      const res = await fetch('/viewer.js', { cache: 'no-cache' });
      if (!res.ok) throw new Error('The viewer for HTML exports is missing from this server.');
      return res.text();
    },
  };
  return platform;
}
