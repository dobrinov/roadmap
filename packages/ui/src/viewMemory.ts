import { isZoom, type ViewState, type Zoom } from './layout';

/** How a plan was being looked at: kept per plan, so it opens the way it was left (after a refresh or a restart). */
export interface SavedView {
  zoom?: Zoom;
  /** The high-level or external board, when that's what was showing. */
  board?: 'high' | 'external';
  /** How far back and ahead the High level view looks, in days. */
  reach?: number;
  collapsed?: Record<string, boolean>;
  collapseByDefault?: boolean;
  /** Company view: plans' headings start folded (Collapse all). */
  foldSections?: boolean;
  hiddenPhases?: Record<string, boolean>;
  showDone?: boolean;
  attention?: boolean;
  allDeps?: boolean;
  compare?: boolean;
  /** The plan's page: chart, report, log, update or team. */
  page?: string;
  /** On the report page: the Monday of the week it shows (a shared link opens that report). */
  week?: number;
}

const KEY = 'roadmap.view:';

const flags = (x: unknown): Record<string, boolean> | undefined => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined;
  const out: Record<string, boolean> = {};
  for (const [k, b] of Object.entries(x)) if (typeof b === 'boolean') out[k] = b;
  return out;
};
const bool = (x: unknown) => (typeof x === 'boolean' ? x : undefined);

/** Only what a saved view may hold, of the right kinds (it may come from a link anyone could have edited). */
function clean(x: unknown): SavedView {
  if (!x || typeof x !== 'object') return {};
  const v = x as Record<string, unknown>;
  const out: SavedView = {
    zoom: isZoom(v.zoom) ? v.zoom : undefined,
    board: v.board === 'high' || v.board === 'external' ? v.board : undefined,
    reach: typeof v.reach === 'number' && v.reach > 0 ? v.reach : undefined,
    collapsed: flags(v.collapsed), collapseByDefault: bool(v.collapseByDefault), foldSections: bool(v.foldSections), hiddenPhases: flags(v.hiddenPhases),
    showDone: bool(v.showDone), attention: bool(v.attention), allDeps: bool(v.allDeps), compare: bool(v.compare),
    page: typeof v.page === 'string' ? v.page : undefined,
    week: typeof v.week === 'number' && Number.isInteger(v.week) ? v.week : undefined,
  };
  for (const k of Object.keys(out) as Array<keyof SavedView>) if (out[k] === undefined) delete out[k];
  return out;
}

export function loadView(path: string): SavedView {
  try { return clean(JSON.parse(localStorage.getItem(KEY + path) ?? '{}')); } catch { return {}; }
}

/** How the plan is being looked at right now, as a saved view (to remember, or to put in a shared link). */
export function snapshotView(view: ViewState, extra: { allDeps: boolean; compare: boolean; page?: string }): SavedView {
  return {
    zoom: view.zoom, board: view.board, reach: view.reach, collapsed: view.collapsed, collapseByDefault: view.collapseByDefault, foldSections: view.foldSections, hiddenPhases: view.hiddenPhases,
    showDone: view.showDone, attention: view.attention, ...extra,
  };
}

export function saveView(path: string, view: ViewState, extra: { allDeps: boolean; compare: boolean; page?: string }): void {
  try { localStorage.setItem(KEY + path, JSON.stringify(snapshotView(view, extra))); } catch { /* storage full or blocked: views just aren't remembered */ }
}

/** Switches that are off unless a link turns them on, so it can leave them out. */
const OFF = ['showDone', 'attention', 'allDeps', 'compare'];

/** A view as one short, URL-safe piece of a link (base64url of its JSON, leaving out what's off or empty). */
export function encodeLinkView(v: SavedView): string {
  const slim = Object.fromEntries(Object.entries(v).filter(([k, x]) =>
    x !== undefined && !(x === false && OFF.includes(k)) && !(x && typeof x === 'object' && !Object.keys(x).length)));
  const bytes = new TextEncoder().encode(JSON.stringify(slim));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The view a link carries; nothing if it can't be read. Switches the link left out are off. */
export function decodeLinkView(s: string): SavedView | null {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    const v = clean(JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))));
    return { ...Object.fromEntries(OFF.map((k) => [k, false])), ...v };
  } catch { return null; }
}

/** A saved view laid over the default one. Missing fields keep the default. */
export function withSaved(view: ViewState, saved: SavedView): ViewState {
  const out = { ...view };
  if (saved.zoom) out.zoom = saved.zoom;
  if (saved.board) out.board = saved.board;
  if (typeof saved.reach === 'number' && saved.reach > 0) out.reach = saved.reach;
  if (saved.collapsed) out.collapsed = { ...saved.collapsed, ...view.collapsed };
  if (saved.collapseByDefault !== undefined) out.collapseByDefault = saved.collapseByDefault;
  if (saved.foldSections !== undefined) out.foldSections = saved.foldSections;
  if (saved.hiddenPhases) out.hiddenPhases = saved.hiddenPhases;
  if (saved.showDone !== undefined) out.showDone = saved.showDone;
  if (saved.attention !== undefined) out.attention = saved.attention;
  return out;
}

/**
 * Which goals were open and which closed no longer fits the plan: it names a goal (or, in the company view, a plan)
 * that isn't there any more, e.g. one renamed or deleted elsewhere.
 */
export function groupsConflict(collapsed: Record<string, boolean>, groupIds: Iterable<string>): boolean {
  const ids = new Set(groupIds);
  return Object.keys(collapsed).some((k) => !ids.has(k));
}

/** Forget which goals were open: back to the default, every goal collapsed, and remember afresh from here. */
export function freshGroups(view: ViewState): ViewState {
  return { ...view, collapsed: {}, collapseByDefault: true, foldSections: undefined };
}
