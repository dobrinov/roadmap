import type { ViewState, Zoom } from './layout';

/** How a plan was being looked at: kept per plan, so it opens the way it was left (after a refresh or a restart). */
export interface SavedView {
  zoom?: Zoom;
  /** The high-level or external board, when that's what was showing. */
  board?: 'high' | 'external';
  /** How far back and ahead the High level view looks, in days. */
  reach?: number;
  collapsed?: Record<string, boolean>;
  collapseByDefault?: boolean;
  hiddenPhases?: Record<string, boolean>;
  showDone?: boolean;
  attention?: boolean;
  allDeps?: boolean;
  compare?: boolean;
  /** The plan's page: chart, log, update or team. */
  page?: string;
}

const KEY = 'roadmap.view:';
const ZOOMS: Zoom[] = ['week', 'month', 'quarter'];

export function loadView(path: string): SavedView {
  try {
    const v = JSON.parse(localStorage.getItem(KEY + path) ?? '{}') as SavedView;
    return v && typeof v === 'object'
      ? { ...v, zoom: v.zoom && ZOOMS.includes(v.zoom) ? v.zoom : undefined, board: v.board === 'high' || v.board === 'external' ? v.board : undefined }
      : {};
  } catch { return {}; }
}

export function saveView(path: string, view: ViewState, extra: { allDeps: boolean; compare: boolean; page?: string }): void {
  const v: SavedView = {
    zoom: view.zoom, board: view.board, reach: view.reach, collapsed: view.collapsed, collapseByDefault: view.collapseByDefault, hiddenPhases: view.hiddenPhases,
    showDone: view.showDone, attention: view.attention, ...extra,
  };
  try { localStorage.setItem(KEY + path, JSON.stringify(v)); } catch { /* storage full or blocked: views just aren't remembered */ }
}

/** A saved view laid over the default one. Missing fields keep the default. */
export function withSaved(view: ViewState, saved: SavedView): ViewState {
  const out = { ...view };
  if (saved.zoom) out.zoom = saved.zoom;
  if (saved.board) out.board = saved.board;
  if (typeof saved.reach === 'number' && saved.reach > 0) out.reach = saved.reach;
  if (saved.collapsed) out.collapsed = { ...saved.collapsed, ...view.collapsed };
  if (saved.collapseByDefault !== undefined) out.collapseByDefault = saved.collapseByDefault;
  if (saved.hiddenPhases) out.hiddenPhases = saved.hiddenPhases;
  if (saved.showDone !== undefined) out.showDone = saved.showDone;
  if (saved.attention !== undefined) out.attention = saved.attention;
  return out;
}
