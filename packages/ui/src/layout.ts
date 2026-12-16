import {
  type Day, type Doc, type Initiative, type Issue, type Item, type LaneMode, type Status, type Vision,
  MONTHS, MONTHS_LONG, addMonths, dayFromYMD, docRange, docToday, formatShort, initiativeStatus, itemTitle, ownLabel,
  blockedItems, earliestAfter, isEvent, phaseColors, slugify, statusOf, usualLength, ymd,
} from '@gantt/core';
import { isProblem } from './health';

import { type Box, type DepShape, type Drawn, routeDep } from './route';
export type { Box, DepShape } from './route';
export { routeDep } from './route';

export type Zoom = 'day' | 'week' | 'month' | 'quarter';

/** The detail slider's stops, finest first: the further right, the more time on screen and the less detail. */
export const ZOOMS: Zoom[] = ['day', 'week', 'month', 'quarter'];
export const ZOOM_NAMES: Record<Zoom, string> = { day: 'Days', week: 'Weeks', month: 'Months', quarter: 'Quarters' };
export const isZoom = (z: unknown): z is Zoom => typeof z === 'string' && (ZOOMS as string[]).includes(z);
/** Days and weeks: every phase on its own row. */
export const phaseRows = (z: Zoom): boolean => z === 'day' || z === 'week';
/** Quarters: one summary line per goal, nothing to open or drag into place. */
export const overview = (z: Zoom): boolean => z === 'quarter';

/** A name short enough for a chip: cut at a word, with an ellipsis. */
function cut(text: string, n = 34): string {
  if (text.length <= n) return text;
  const at = text.lastIndexOf(' ', n - 1);
  return `${text.slice(0, at > n / 2 ? at : n - 1).replace(/[\s·,:;(&-]+$/, '')}…`;
}

export interface ViewState {
  zoom: Zoom;
  /**
   * Instead of the chart, a board of what shipped, what's coming soon and what's later: `high` for leadership (with
   * risks and freezes), `external` for customers (only their words). Unset: the chart, at `zoom`.
   */
  board?: 'high' | 'external';
  /** High level: how many days back and ahead it looks. Unset: a month. */
  reach?: number;
  /** Vision ids that are expanded (default: everything except undecided). */
  collapsed: Record<string, boolean>;
  /** Groups not listed in `collapsed` start collapsed (the default in the app). */
  collapseByDefault?: boolean;
  /** Leave out ideas that are not committed yet (presentations list them on their own slide). */
  hideUndecided?: boolean;
  /** Only show this stretch of time (presentations): work outside it is left out, bars that cross it are cut at its edges. */
  window?: { start: Day; end: Day };
  /** Spread the days out so the timeline is at least this wide (a short window on a slide). */
  minWidth?: number;
  /** Fit the whole timeline into exactly this many pixels (slides), shrinking or stretching the days, so nothing is cut off. */
  fitWidth?: number;
  /** Size of everything on the chart (1 = normal); larger on big screens so timelines don't look tiny. */
  scale?: number;
  hiddenPhases: Record<string, boolean>;
  /** Only show this vision (presentation slides). */
  onlyVision?: string;
  /** Only show these phases and launches (exporting a selection): everything else, and rows left empty, are left out. */
  onlyItems?: string[];
  /** Only show these goals (exporting some goals' timeline): the rest are left out, and the timeline fits their work. */
  onlyVisions?: string[];
  /** Company view: visions are teams, initiatives are summarised as one bar each. */
  company?: boolean;
  /**
   * Company view: each plan's goals under a heading with the plan's name, in this order. A section is folded away
   * when `collapsed["plan:<id>"]` is true, else when `foldSections` is (they start open).
   */
  sections?: Array<{ id: string; title: string; visionIds: string[] }>;
  /** Company view: Collapse all folds the plans' headings too (a heading folded or opened by hand keeps its state). */
  foldSections?: boolean;
  /** Only initiatives that are at risk or need watching. */
  attention?: boolean;
  /** Show initiatives whose work is all done. Hidden by default; done items in active initiatives always show, greyed out. */
  showDone?: boolean;
  /** The plan view: adds "Add initiative" and "Add a goal" rows, and hints in empty initiatives. */
  editable?: boolean;
}

export const PX_PER_DAY: Record<Zoom, number> = { day: 36, week: 14, month: 5, quarter: 2.4 };

export interface Colors { fill: string; border: string; text: string; soft: string }

export type Seg =
  /** `neutral`: drawn in the theme's quiet grey instead of a phase colour (collapsed groups). */
  | { kind: 'bar'; x: number; w: number; top: number; h: number; itemIds: string[]; label: string; /** For the hover tooltip: the whole name, and its dates and length. */ full?: string; when?: string; tip: string; colors: Colors; style: 'solid' | 'dashed' | 'hatched'; soft: boolean; /** It usually takes a range of time (6 to 8 weeks) and could be sooner: the bar to the shortest is drawn pale and dashed (in progress, could end any day), and the usual window after it, this wide, solid. */ upTo?: number; upToLabel?: string; fixed: boolean; done: boolean; comments: number; compact: boolean; /** Open questions about its work: a "?" on its corner. */ questions?: number; late?: string; ends?: { l: boolean; r: boolean }; /** Joined to the bar before it and waits on it: a marker on the seam. */ linked?: boolean; problem?: boolean; neutral?: boolean; /** Blocked: drawn red, its late badge too. */ blocked?: boolean; /** Waits (directly or further back) on a blocked initiative: red too, with a dashed outline. */ waiting?: boolean; /** Runs into a release freeze that stops its kind of work: an amber outline. */ frozen?: boolean }
  | { kind: 'ms'; cx: number; cy: number; size: number; itemId: string; label: string; tip: string; colors: Colors; tentative: boolean; fixed: boolean; done: boolean; showLabel: boolean; /** Extra room before its label, where lines to the work that waits on it leave from its right corner. */ lead?: number; /** Open questions about it: a "?" on its corner. */ questions?: number; neutral?: boolean; /** Joined to the bar it ends and waits on it. */ linked?: boolean; /** Waits on a blocked initiative: a red outline. */ waiting?: boolean; /** Labels to try, longest first, when there is room (see placeLabels). */ labels?: string[]; /** Lands in a release freeze: an amber ring. */ frozen?: boolean }
  | { kind: 'tail'; x: number; w: number; top: number; h: number; itemId: string; label: string; tip: string; /** Blocked work is late in red, not amber. */ blocked?: boolean }
  /** A summary bar, tinted by the worst health of the work under it. */
  | { kind: 'pill'; x: number; w: number; top: number; h: number; tone: Status['tone']; tip: string; pickId?: string }
  /** maybe: an undecided idea's rough window; window: a committed timeframe with no phases yet; track: the timeframe behind its phases. */
  | { kind: 'band'; x: number; w: number; top: number; h: number; label: string; tip: string; variant?: 'maybe' | 'window' | 'track' }
  | { kind: 'note'; x: number; y: number; text: string; tone?: 'risk'; tip?: string };

export interface Row {
  key: string;
  /** `section`: a plan's heading in the company view, above that plan's goals. */
  kind: 'section' | 'vision' | 'initiative' | 'task' | 'add';
  /** "Add" rows: the vision a new initiative goes into, or null for a new goal. */
  addTo?: string | null;
  depth: 0 | 1 | 2;
  y: number;
  h: number;
  title: string;
  /** Goal and initiative rows: their short description (`> …` under the heading), shown when you hover the name. */
  description?: string;
  status?: Status;
  canToggle: boolean;
  expanded: boolean;
  undecided: boolean;
  visionId: string;
  initiativeId?: string;
  itemId?: string;
  phaseColor?: Colors;
  segs: Seg[];
  /** Initiative rows: how its phases are laid out, and whether it was chosen for this initiative. */
  lanes?: { mode: LaneMode; own: boolean; count: number; overlaps: boolean;
    /** The line (from 0) each of its shown phases is on, and which lines have something on them. */
    placed: Record<string, number>; used: boolean[] };
  /** Initiative rows: why it is blocked ('' when no reason was given). */
  blocked?: string;
  /** Every problem on this row (for goals and plans, everything under them), worst first, for the tooltip on its dot. */
  problems?: string[];
  /** Vision rows: every item in the group (a collapsed row stands for all of them). */
  itemIds?: string[];
  /** Summary rows (collapsed): what sits under each spot, for the hover tooltip. */
  spots?: Spot[];
  line: number;
}

export interface Spot {
  id: string;
  /** Bars span x..x+w; launches have w = 0 at their centre. */
  x: number;
  w: number;
  title: string;
  when: string;
  flags: string;
  color: string;
  launch: boolean;
  late: boolean;
}

export interface Dep {
  /** Item ids, or "#<initiative id>" when the chart summarises initiatives. */
  from: string;
  to: string;
  /** Halfway along the line, where its remove button goes. */
  mid?: { x: number; y: number };
  d: string;
  /** Part of a blocked chain: both ends are held up by a blocked initiative. */
  blocked: boolean;
  /** Neighbours that touch on one line: no line is drawn, but the link still counts for highlighting. */
  touching?: boolean;
  /** To or from finished work: kept for highlighting, never drawn. */
  hidden?: boolean;
  /** Where the line arrives, heading which way: its arrowhead points into the work that waits. */
  end?: { x: number; y: number; dx: number; dy: number };
  /** Days between the first day the waiting work could start and the day it does: below 0, it starts too early. */
  slack?: number;
  /** The work it waits on is done: nothing left to watch. */
  done?: boolean;
  /**
   * The two ends are in different goals, far apart: instead of a line across the chart, each end gets a short stub and
   * a chip naming the other end (`start` is where the line leaves, heading `dx`,`dy`).
   */
  far?: { fromLabel: string; toLabel: string; start: { x: number; y: number; dx: number; dy: number } };
}

export interface Layout {
  zoom: Zoom;
  rows: Row[];
  width: number;
  height: number;
  ppd: number;
  start: Day;
  end: Day;
  months: Array<{ x: number; w: number; label: string; current: boolean }>;
  todayX: number | null;
  /** Release freezes, drawn behind everything: the whole height for everyone, or just the rows of the goals they're for. */
  freezes: Array<{ /** Its line in the file. */ line: number; x: number; w: number; top: number; h: number; /** Its name, wrapped onto as many lines as it needs (up to three) to fit its width. */ lines: string[]; tip: string; /** Its name: where it's drawn (the top of the text, `start` or `middle` anchored at x) and the box a click lands in. */ label: FreezeLabel }>;
  deps: Dep[];
  itemY: Map<string, number>;
  /** Initiatives whose work is all done (hidden unless `showDone`). */
  doneLanes: number;
  /** The month the plan's year starts in (for quarter labels). */
  yearStart: number;
  /** Week zoom: where a new year begins (Jan 1), marked with a dashed line and the year, since week labels carry no year. */
  yearMarks: Array<{ x: number; year: number }>;
  /** How much the chart is scaled up (see ViewState.scale). */
  scale: number;
  rowH: { vision: number; initiative: number; task: number };
  laneH: number;
  /** The end of the plan's own `range`, when it has one: filling the screen stops soon after it. */
  rangeEnd?: Day;
}

export const ROW_H = { vision: 44, initiative: 36, task: 30 };
/** Distance between lines inside an initiative's row. */
export const LANE_H = 28;
/** The closer the zoom, the taller timelines and milestones (and the rows that hold them). */
export const DETAIL: Record<Zoom, number> = { day: 1.4, week: 1.2, month: 1, quarter: 0.9 };
/**
 * How much to scale the chart for a window this size: 1 on a laptop, growing on big monitors (up to 1.4 at 2560×1440)
 * so timelines don't look tiny there. Smaller windows keep the normal size, which is already compact.
 */
export function screenScale(width: number, height: number): number {
  const k = Math.min(width / 1440, height / 860);
  return k <= 1 ? 1 : Math.round(Math.min(1.4, 1 + (k - 1) * 0.6) * 20) / 20;
}

/** Collapsed groups: a gap longer than this between pieces of work shows as a pause (a break in the bar). */
export const PAUSE_DAYS = 7;

const DONE_COLORS: Colors = phaseColors('slate');
/** Late work, in the collapsed timeline. */
const LATE_COLORS: Colors = { fill: '#FEF3C7', border: '#F59E0B', text: '#78350F', soft: '#FFFBEB' };
/** An agreed date that is at risk (an amber solid diamond). */
const AT_RISK_COLORS: Colors = LATE_COLORS;
/** A milestone that happens when what it waits on is ready (`when ready`): teal, so it reads apart from dated ones. */
export const READY_COLORS: Colors = { fill: '#CCFBF1', border: '#0D9488', text: '#134E4A', soft: '#F0FDFA' };
/** Open work in a blocked initiative. */
const BLOCKED_COLORS: Colors = { fill: '#FEE2E2', border: '#DC2626', text: '#7F1D1D', soft: '#FEF2F2' };

export function isUndecidedVision(v: Vision): boolean {
  return v.initiatives.length > 0 && v.initiatives.every((i) => !!i.maybe);
}

export function defaultView(_doc: Doc, zoom: Zoom = 'month'): ViewState {
  return { zoom, collapsed: {}, collapseByDefault: true, hiddenPhases: {} };
}

export function isCollapsed(view: ViewState, visionId: string): boolean {
  return view.collapsed[visionId] ?? !!view.collapseByDefault;
}

/** A plan's section (company view) starts open, whatever goals do, until Collapse all. */
export function isSectionFolded(view: ViewState, key: string): boolean {
  return view.collapsed[key] ?? !!view.foldSections;
}

export function toggleGroup(view: ViewState, visionId: string): ViewState {
  if (visionId.startsWith('plan:')) return { ...view, collapsed: { ...view.collapsed, [visionId]: !isSectionFolded(view, visionId) } };
  return { ...view, collapsed: { ...view.collapsed, [visionId]: !isCollapsed(view, visionId) } };
}

/** Switching zoom keeps which goals are open and which are folded. */
export function setZoom(view: ViewState, zoom: Zoom): ViewState {
  return zoom === view.zoom && !view.board ? view : { ...view, zoom, board: undefined };
}

/** Shows the high-level or external board instead of the chart; the chart keeps its zoom for when you come back. */
export function setBoard(view: ViewState, board: 'high' | 'external'): ViewState {
  return view.board === board ? view : { ...view, board };
}

/**
 * Expand or collapse every group, including ones that appear later. In the company view, Collapse all folds the
 * plans' headings too; Expand all keeps the ones folded by hand, unless everything else is open already.
 */
export function setAllGroups(view: ViewState, collapse: boolean): ViewState {
  const plans = Object.entries(view.collapsed).filter(([k]) => k.startsWith('plan:'));
  const goalsOpen = !view.collapseByDefault && !view.foldSections && !Object.entries(view.collapsed).some(([k, v]) => v && !k.startsWith('plan:'));
  // Folded by hand: kept, except by a second Expand all.
  const kept = collapse || !goalsOpen ? Object.fromEntries(plans.filter(([, v]) => v)) : {};
  return { ...view, collapsed: kept, collapseByDefault: collapse, foldSections: collapse };
}

function charsFit(width: number, fontPx = 11): number {
  return Math.floor((width - 14) / (fontPx * 0.56));
}

/** Where a launch's drawn date label ends (its diamond's right edge when it has none): links and handles start after it. */
export function msRight(g: { cx: number; size: number; label: string; showLabel: boolean; lead?: number }, k = 1): number {
  // The label starts 7px after the diamond (more when lines leave from its right corner); 11px text runs about 0.6em a character.
  return g.cx + g.size / 2 + (g.showLabel ? 7 * k + (g.lead ?? 0) + g.label.length * 11 * k * 0.6 : 0);
}

/** Where a launch's date label starts. */
export function msLabelX(g: { cx: number; size: number; lead?: number }, k = 1): number {
  return g.cx + g.size / 2 + 7 * k + (g.lead ?? 0);
}

/** Words wrapped onto lines that fit `width`, at most `max` of them; what doesn't fit is cut short with "…". */
export function wrapLabel(text: string, width: number, fontPx = 11, max = 3): string[] {
  const n = charsFit(width + 6, fontPx);
  if (n < 3) return [];
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let i = 0;
  while (i < words.length && lines.length < max) {
    let line = words[i++]!;
    while (i < words.length && `${line} ${words[i]}`.length <= n) line += ` ${words[i++]}`;
    lines.push(line);
  }
  const cut = (s: string) => `${s.slice(0, n - 1).trimEnd()}…`;
  if (i < words.length) lines[lines.length - 1] = cut(`${lines[lines.length - 1]} ${words.slice(i).join(' ')}`);
  return lines.map((l) => (l.length > n ? cut(l) : l));
}

export function fitLabel(text: string, width: number, fontPx = 11): string {
  const n = charsFit(width, fontPx);
  // Too narrow for any of the name: an ellipsis says there is one (the tooltip shows it), if even that fits.
  if (n < 3) return text && width >= fontPx * 1.6 ? '…' : '';
  return text.length <= n ? text : `${text.slice(0, Math.max(1, n - 1))}…`;
}

/**
 * Everything linked to `id` by drawn dependencies: what it waits on (all the way back), what waits on it (all the way
 * forward), and whatever else that later work waits on directly, from any goal: it can't happen until those are done too.
 */
export function relatedTo(layout: Layout, id: string): Set<string> {
  const up = new Set([id]);
  const down = new Set([id]);
  const walk = (set: Set<string>, from: 'from' | 'to', to: 'from' | 'to') => {
    const queue = [id];
    while (queue.length) {
      const cur = queue.pop()!;
      for (const d of layout.deps) {
        if (d[to] !== cur || set.has(d[from])) continue;
        set.add(d[from]); queue.push(d[from]);
      }
    }
  };
  walk(up, 'from', 'to'); // upstream
  walk(down, 'to', 'from'); // downstream
  const out = new Set([...up, ...down]);
  for (const d of layout.deps) if (d.to !== id && down.has(d.to)) out.add(d.from);
  return out;
}

/** These items and everything they wait on, all the way back: what has to happen first. */
export function upstreamOf(layout: Layout, ids: Iterable<string>): Set<string> {
  const out = new Set(ids);
  const queue = [...out];
  while (queue.length) {
    const cur = queue.pop()!;
    for (const d of layout.deps) {
      if (d.to !== cur || out.has(d.from)) continue;
      out.add(d.from); queue.push(d.from);
    }
  }
  return out;
}

/**
 * Things on the same line that touch read as one: bars that meet (one ends the day before the next starts) get square,
 * shared edges, and a launch at the end of a bar caps it, centred on the bar's square end.
 */
export function joinTouching(segs: Seg[], waits: (from: string, to: string) => boolean = () => false): Seg[] {
  const bars = segs.filter((g): g is Extract<Seg, { kind: 'bar' }> => g.kind === 'bar' && !g.compact);
  const ends = new Map<Seg, { l: boolean; r: boolean }>();
  const snap = new Map<Seg, number>();
  /** Joined to the one before it, and waits on it: the seam gets a small marker so the dependency still shows. */
  const linked = new Set<Seg>();
  const waitsAny = (froms: string[], tos: string[]) => froms.some((f) => tos.some((t) => waits(f, t)));
  for (const a of bars) for (const b of bars) {
    if (a === b || a.top !== b.top || Math.abs(a.x + a.w - b.x) > 1) continue;
    if (waitsAny(a.itemIds, b.itemIds)) linked.add(b);
    ends.set(a, { ...(ends.get(a) ?? { l: true, r: true }), r: false });
    ends.set(b, { ...(ends.get(b) ?? { l: true, r: true }), l: false });
  }
  for (const m of segs) {
    if (m.kind !== 'ms') continue;
    const bar = bars.find((b) => Math.abs(b.top + b.h / 2 - m.cy) < 1 && Math.abs(m.cx - (b.x + b.w)) <= m.size && m.cx > b.x + b.w / 2);
    if (!bar) continue;
    ends.set(bar, { ...(ends.get(bar) ?? { l: true, r: true }), r: false });
    snap.set(m, bar.x + bar.w);
    if (waitsAny(bar.itemIds, [m.itemId])) linked.add(m);
  }
  if (!ends.size) return segs;
  return segs.map((g) => {
    const extra = linked.has(g) ? { linked: true } : {};
    return ends.has(g) ? { ...g, ends: ends.get(g), ...extra } as Seg : snap.has(g) ? { ...g, cx: snap.get(g)!, ...extra } as Seg : g;
  });
}

/** Where the "Today" label (`width` px wide) goes: centred on the line, but never cut off at either edge of the chart. */
export function todayLabelLeft(todayX: number, chartWidth: number, width = 36): number {
  return Math.max(0, Math.min(chartWidth - width, todayX - width / 2));
}

/** About how wide 11px label text is, per character. */
const CHAR_W = 6.6;

type MsSeg = Extract<Seg, { kind: 'ms' }>;
const isFixedMs = (g: Seg): g is MsSeg => g.kind === 'ms' && g.fixed;

/** Agreed dates are drawn last, so a goal on the same day never hides one. */
export function fixedOnTop(segs: Seg[]): Seg[] {
  return [...segs.filter((g) => !isFixedMs(g)), ...segs.filter(isFixedMs)];
}

/**
 * Gives each launch on a line the longest label that fits ("Name · date", else just the date) without running into
 * a bar, another launch or another launch's label on the same line; one that doesn't fit at all is left out (the
 * tooltip still has it). Agreed dates go first and always keep at least their date, since they matter most.
 */
export function placeLabels(segs: Seg[], k = 1): Seg[] {
  const out = segs.map((g) => (g.kind === 'ms' || g.kind === 'bar' ? { ...g } : g));
  const ms = out.filter((g): g is MsSeg => g.kind === 'ms' && g.showLabel);
  if (!ms.length) return fixedOnTop(out);
  type Box = { y: number; a: number; b: number; owner: Seg };
  const sameLine = (y1: number, y2: number) => Math.abs(y1 - y2) < 10 * k;
  const taken: Box[] = [];
  for (const g of out) {
    if (g.kind === 'bar') taken.push({ y: g.top + g.h / 2, a: g.x, b: g.x + g.w, owner: g });
    if (g.kind === 'ms') taken.push({ y: g.cy, a: g.cx - g.size / 2, b: g.cx + g.size / 2, owner: g });
  }
  const order = [...ms].sort((p, q) => Number(q.fixed) - Number(p.fixed) || p.cx - q.cx);
  for (const m of order) {
    const a = m.cx + m.size / 2 + 2 * k;
    const end = (text: string) => m.cx + m.size / 2 + 7 * k + (m.lead ?? 0) + text.length * CHAR_W * k + 4 * k;
    const clash = (text: string) => taken.filter((t) => t.owner !== m && sameLine(t.y, m.cy) && t.a < end(text) && a < t.b);
    const options = m.labels?.length ? m.labels : [m.label];
    let fit = options.find((text) => !clash(text).length);
    // No room with the gap before its label (for its lines): the label matters more, so it gives the gap up.
    if (fit === undefined && m.lead) {
      const lead = m.lead;
      m.lead = undefined;
      fit = options.find((text) => !clash(text).length);
      if (fit === undefined) m.lead = lead;
    }
    if (fit === undefined && !m.fixed) { m.showLabel = false; continue; }
    m.label = fit ?? options[options.length - 1]!;
    // An agreed date with no room keeps its date anyway, and a bar it runs over gives up its own label instead.
    if (fit === undefined) for (const t of clash(m.label)) if (t.owner.kind === 'bar') t.owner.label = '';
    taken.push({ y: m.cy, a, b: end(m.label), owner: m });
  }
  return fixedOnTop(out);
}

/**
 * The day a launch is drawn at. A launch sits at the start of its day, where a bar that ends the day before stops; a
 * "when ready" one that lands on the day its work ends is drawn at the end of that day instead, so it meets the bar.
 */
export function drawnDay(doc: Doc, it: Item): Day {
  const meets = it.ready && it.after.some((id) => { const s = doc.itemById.get(id); return !!s && !isEvent(doc, s) && s.end === it.start; });
  return meets ? it.start + 1 : it.start;
}

export function computeLayout(doc: Doc, view: ViewState, issues: Issue[], comments: Record<string, number> = {}): Layout {
  const hideDone = !view.showDone;
  /** An initiative whose every item is done: its whole swimlane is hidden unless done work is shown. */
  const isFinished = (ini: Initiative) => !ini.maybe && ini.items.length > 0 && ini.items.every((it) => it.done);
  const finished = (ini: Initiative) => hideDone && isFinished(ini);
  const doneLanes = doc.initiatives.filter(isFinished).length;
  const openItems = hideDone ? doc.initiatives.filter((i) => !finished(i)).flatMap((i) => i.items) : doc.items;
  // Trim the timeline to what's left, so finished months don't take up the left of the chart.
  const picked = view.onlyItems ? doc.items.filter((it) => view.onlyItems!.includes(it.id)) : [];
  // A selection is shown on its own months: from the month its first item starts, to a month past its last (room for labels).
  // Some goals on their own: the timeline fits their work (still open work, unless finished work is shown).
  const goalItems = view.onlyVisions ? openItems.filter((it) => view.onlyVisions!.includes(it.visionId)) : [];
  const own = picked.length ? picked : goalItems;
  const range = own.length
    ? (() => { const a = ymd(Math.min(...own.map((i) => i.start))), b = Math.max(...own.map((i) => i.end)); return { start: dayFromYMD(a.year, a.month0, 1), end: addMonths(dayFromYMD(ymd(b).year, ymd(b).month0, 1), 2) - 1 }; })()
    : docRange(hideDone && openItems.length ? { ...doc, items: openItems } : doc);
  const start = view.window ? Math.max(range.start, view.window.start) : range.start;
  const end = view.window ? Math.min(range.end, view.window.end) : range.end;
  const k = view.scale ?? 1;
  const sz = (n: number) => Math.round(n * k);
  /** Sizes that grow with the zoom: the more detailed the view, the taller bars, milestones and their rows. */
  const zh = (n: number) => Math.round(n * k * DETAIL[view.zoom]);
  const RH = { vision: sz(ROW_H.vision), initiative: zh(ROW_H.initiative), task: zh(ROW_H.task) };
  /** Bars are a little taller in the taller rows. */
  const barH = (rowH: number) => zh(rowH > RH.task ? 22 : 18);
  const fit = (text: string, width: number) => fitLabel(text, width, 11 * k);
  const ppd = view.fitWidth ? view.fitWidth / (end + 1 - start) : Math.max(PX_PER_DAY[view.zoom] * k, (view.minWidth ?? 0) / (end + 1 - start));
  const X = (d: Day) => Math.round((Math.max(start, Math.min(end + 1, d)) - start) * ppd);
  const today = docToday(doc);
  const inWindow = (it: Item) => !view.window || (it.end >= start && it.start <= end);
  const only = view.onlyItems ? new Set(view.onlyItems) : null;
  const visible = (it: Item) => !view.hiddenPhases[it.phase] && inWindow(it) && (!only || only.has(it.id));
  /** Done work in an active initiative stays on its line, greyed out. */
  const held = blockedItems(doc);
  // Done is grey, blocked red, late amber; everything else its phase colour.
  // A blocked initiative's own open work is filled red (it also says why in a note). Work that waits on it, all the
  // way down, keeps its phase colour inside a red dashed outline, so the two read differently.
  const isBlocked = (it: Item) => !it.done && !!held.get(it.id)?.direct;
  const waitingOn = (it: Item) => { const b = held.get(it.id); return !it.done && b && !b.direct ? b.initiative : undefined; };
  /** Agreed dates that something runs into ("Agreed date at risk"). */
  const clashing = new Set(issues.filter((i) => i.kind === 'dependency' && i.itemId && !i.causeOf && (i.agreed || i.severity === 'error')).map((i) => i.itemId!));
  /** An agreed date that won't hold as things stand: something runs into it, or it waits on blocked work. */
  const dateAtRisk = (it: Item) => it.fixed && !it.done && (clashing.has(it.id) || !!waitingOn(it));
  // Blocked work is red, and so is everything that waits on it, all the way down (that keeps its dashed outline).
  const colorsOf = (it: Item) => (it.done ? DONE_COLORS : isBlocked(it) || waitingOn(it) ? BLOCKED_COLORS
    : dateAtRisk(it) ? AT_RISK_COLORS
    : it.ready && !it.done ? READY_COLORS
    : overdue.has(it.id) ? LATE_COLORS : phaseColors(phaseOf(it).color));
  const phaseOf = (it: Item) => doc.phaseById.get(it.phase)!;
  const isMs = (it: Item) => isEvent(doc, it);
  const overdue = new Set(issues.filter((i) => i.kind === 'overdue').map((i) => i.itemId));
  /** Launches in a release freeze that nobody has accepted or snoozed. */
  const frozen = new Set(issues.filter((i) => i.kind === 'freeze' && i.severity !== 'accepted' && i.severity !== 'snoozed').map((i) => i.itemId));
  /** Work that needs something sooner than it usually takes (6 to 8 weeks): an amber outline, like a freeze. */
  const soon = new Map(issues.filter((i) => i.atRisk && i.severity === 'warning' && i.itemId).map((i) => [i.itemId!, i.title]));
  for (const id of soon.keys()) frozen.add(id);

  const rows: Row[] = [];
  const itemY = new Map<string, number>();
  /** Items drawn inside a collapsed group's single row (their links are not drawn), by the group's id. */
  const collapsedIn = new Map<string, string>();
  let y = 0;

  const whenText = (it: Item) => (isMs(it) || it.start === it.end
    ? `${formatShort(it.start)}${it.tentative ? ' (tentative)' : ''}`
    : it.latest !== undefined
      ? `from ${formatShort(it.start)}, usually ${usualLength(it)} (done ${formatShort(it.end)} – ${formatShort(it.latest)}), could be sooner`
      : `${formatShort(it.start)} – ${it.softEnd ? '~' : ''}${formatShort(it.end)}`);
  const openQuestions = (it: Item) => it.questions.filter((q) => !q.answer).length;
  const flagText = (it: Item) => [
    it.fixed ? (dateAtRisk(it) ? 'agreed date at risk' : 'agreed by all stakeholders') : '',
    it.ready && !it.done ? 'when what it waits on is ready' : '',
    waitingOn(it) ? `waiting on ${waitingOn(it)!.title}, which is blocked` : '',
    soon.has(it.id) ? `at risk: ${soon.get(it.id)!.replace(/^.*? needs /, 'needs ')}` : '',
    it.done ? 'done' : '',
    openQuestions(it) ? `${openQuestions(it)} open question${openQuestions(it) === 1 ? '' : 's'}` : '',
  ].filter(Boolean).join(', ');

  const barFor = (group: Item[], rowH: number, compact: boolean, detail: boolean): Seg => {
    const it = group[0]!;
    const ph = phaseOf(it);
    const x = X(it.start);
    const w = Math.max(6, X(it.end + 1) - x);
    const h = compact ? sz(6) : barH(rowH);
    const titles = group.map((g) => itemTitle(doc, g));
    const short = group.map((g) => ownLabel(doc, g) ?? ph.name).join(' + ');
    const label = detail ? `${short} · ${whenText(it)}` : short;
    const flags = flagText(it);
    const allDone = group.every((g) => g.done);
    // Late work carries a "+25d" badge at the end of its own bar, so what starts next never hides it.
    const lateBy = !compact && !allDone && group.some((g) => overdue.has(g.id)) ? today - it.end : 0;
    const late = lateBy > 0 ? `+${lateBy}d` : undefined;
    const badgeW = late ? (late.length * 6 + 16) * k : 0;
    const shown = compact ? '' : fit(label, w - badgeW);
    const upTo = !compact && !allDone && group.length === 1 && it.latest !== undefined ? X(it.latest + 1) - (x + w) : 0;
    return {
      kind: 'bar', x, w, top: Math.round((rowH - h) / 2), h, itemIds: group.map((g) => g.id), late,
      ...(upTo > 0 ? { upTo, upToLabel: usualLength(it).replace(/^(\d+) to (\d+)/, '$1–$2') } : {}),
      label: shown, full: compact ? undefined : titles.join(' + '), when: compact ? undefined : `${whenText(it)}${flags ? ` · ${flags}` : ''}`, tip: `${titles.join(' + ')} · ${whenText(it)}${flags ? ` · ${flags}` : ''}`,
      colors: allDone ? DONE_COLORS : group.some((g) => isBlocked(g) || !!waitingOn(g)) ? BLOCKED_COLORS : group.some(dateAtRisk) ? AT_RISK_COLORS : group.some((g) => !g.done && overdue.has(g.id)) ? LATE_COLORS : phaseColors(ph.color), style: ph.style === 'milestone' || allDone ? 'solid' : ph.style, soft: it.softEnd && !allDone,
      fixed: group.some((g) => g.fixed), done: allDone, blocked: !allDone && group.some(isBlocked), waiting: !allDone && !group.some(isBlocked) && group.some((g) => !!waitingOn(g)), frozen: !allDone && group.some((g) => frozen.has(g.id)) || undefined,
      comments: group.reduce((n, g) => n + (comments[g.id] ?? 0), 0), compact,
      questions: group.reduce((n, g) => n + openQuestions(g), 0),
    };
  };
  /**
   * A launch, labelled with its date. `named` also offers its name for when there is room (see placeLabels):
   * `short` on a row that already names the initiative, `full` (with the initiative's name) on a goal's row.
   */
  /** Work that something else waits on. */
  const feeds = new Set(doc.items.flatMap((i) => i.after));
  const msFor = (it: Item, rowH: number, compact: boolean, named: 'none' | 'short' | 'full'): MsSeg => {
    const ph = phaseOf(it);
    const size = compact ? sz(8) : zh(12);
    const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
    const name = ownLabel(doc, it) ?? (named === 'full' ? `${ini?.title ?? ''} ${ph.name}`.trim() : ph.name);
    const date = `${formatShort(it.start)}${it.tentative ? '?' : ''}`;
    return {
      // At the start of its day, where a bar that ends the day before stops: launches on the same date line up.
      kind: 'ms', cx: X(drawnDay(doc, it)), cy: Math.round(rowH / 2), size, itemId: it.id,
      label: date, labels: named === 'none' ? undefined : [`${name} · ${date}`, date],
      tip: `${itemTitle(doc, it)} · ${whenText(it)}${flagText(it) ? ` · ${flagText(it)}` : ''}`,
      colors: colorsOf(it), tentative: it.tentative, fixed: it.fixed, done: it.done, showLabel: !compact, questions: openQuestions(it),
      // Something waits on it: room between the diamond and its label for lines to leave from its right corner.
      lead: !compact && feeds.has(it.id) ? Math.round(12 * k) : undefined,
      // An agreed date at risk is already red or amber; other launches that wait on blocked work get a red outline.
      waiting: !it.fixed && !!waitingOn(it),
      frozen: frozen.has(it.id) || undefined,
    };
  };
  /** With `merge`, phases of the same kind on the same dates share one bar ("A + B"); otherwise each gets its own. */
  const segsFor = (items: Item[], rowH: number, compact: boolean, detail = false, merge = true): Seg[] => {
    const out: Seg[] = [];
    const groups = new Map<string, Item[]>();
    for (const it of items.filter(visible)) {
      if (isMs(it)) { out.push(msFor(it, rowH, compact, compact ? 'none' : 'short')); continue; }
      const key = merge ? `${it.phase}:${it.start}:${it.end}` : it.id;
      groups.set(key, [...(groups.get(key) ?? []), it]);
    }
    const bars = [...groups.values()].map((g) => barFor(g, rowH, compact, detail));
    if (!compact) {
      for (const it of items.filter((i) => visible(i) && overdue.has(i.id) && !isMs(i))) {
        const x = X(it.end + 1);
        const w = Math.max(6, X(today + 1) - x);
        const h = barH(rowH);
        out.push({ kind: 'tail', x, w, top: Math.round((rowH - h) / 2), h, itemId: it.id, label: `+${today - it.end}d`, blocked: isBlocked(it), tip: `${itemTitle(doc, it)} is ${today - it.end} days late: it was due ${formatShort(it.end)} and is still open` });
      }
    }
    // Late tails go underneath so they never cover the next phase.
    return [...out.filter((o) => o.kind === 'tail'), ...bars, ...out.filter((o) => o.kind !== 'tail')];
  };
  const band = (ini: Initiative, rowH: number, top: number, h: number, withLabel: boolean): Seg | null => {
    if (ini.maybe?.start === undefined) return null;
    const x = X(ini.maybe.start);
    const w = Math.max(10, X(ini.maybe.end! + 1) - x);
    const label = `Maybe · ${ini.maybe.text}`;
    return { kind: 'band', x, w, top, h, label: withLabel ? fit(label, w) : '', tip: `${ini.title} · not committed · ${ini.maybe.text}` };
  };

  /** A collapsed group of undecided ideas: one dotted band from the earliest rough window to the latest. */
  const undecidedBand = (inis: Initiative[], rowH: number): Seg[] => {
    const dated = inis.filter((i) => i.maybe?.start !== undefined);
    if (!dated.length) return [];
    const s0 = Math.min(...dated.map((i) => i.maybe!.start!));
    const e0 = Math.max(...dated.map((i) => i.maybe!.end!));
    const x = X(s0);
    const w = Math.max(10, X(e0 + 1) - x);
    const n = inis.length;
    return [{ kind: 'band', x, w, top: Math.round((rowH - zh(22)) / 2), h: zh(22), label: '', tip: `${n} undecided idea${n === 1 ? '' : 's'} · maybe ${formatShort(s0)} – ${formatShort(e0)}${dated.length < n ? ` · ${n - dated.length} with no date` : ''}` }];
  };

  /** An initiative's planned timeframe from its heading: a plain bar, or a faint track behind its phases. */
  const windowBand = (ini: Initiative, rowH: number, variant: 'window' | 'track'): Seg | null => {
    if (!ini.window || ini.window.end < start || ini.window.start > end) return null;
    const x = X(ini.window.start);
    const w = Math.max(10, X(ini.window.end + 1) - x);
    const when = `${formatShort(ini.window.start)} – ${formatShort(ini.window.end)}`;
    if (variant === 'track') return { kind: 'band', variant, x, w, top: 3, h: rowH - 6, label: '', tip: `${ini.title} · planned ${when}` };
    const h = barH(rowH);
    return { kind: 'band', variant, x, w, top: Math.round((rowH - h) / 2), h, label: fit(`Planned · ${when}`, w), tip: `${ini.title} · planned ${when} · no phases yet` };
  };

  /** One bar for the whole extent of some items (coloured by health), plus their launches, named where there is room. */
  const span = (items: Item[], rowH: number, title: string, names: 'short' | 'full', pickId?: string): Seg[] => {
    const out: Seg[] = [];
    const bars = items.filter((it) => visible(it) && !isMs(it));
    const all = items.filter(visible);
    if (all.length) {
      const s0 = Math.min(...all.map((b) => b.start));
      const e0 = Math.max(...(bars.length ? bars : all).map((b) => b.end));
      const st = statusOf(doc, items, issues, today);
      // The same height as a phase bar, so a timeline looks the same in every view.
      const ph = barH(rowH);
      out.push({ kind: 'pill', x: X(s0), w: Math.max(10, X(e0 + 1) - X(s0)), top: Math.round(rowH / 2 - ph / 2), h: ph, tone: st.tone, tip: `${title} · ${formatShort(s0)} – ${formatShort(e0)} · ${st.text}`, pickId });
    }
    out.push(...items.filter((i) => visible(i) && isMs(i)).sort((a, b) => a.start - b.start).map((it) => msFor(it, rowH, false, names)));
    // A name that would run into the next launch is cut to just its date, or left out if even that doesn't fit.
    return placeLabels(out, k);
  };

  /**
   * An item's name where its initiative isn't beside it (a folded goal, a link's label): its own name ("UK/CA")
   * gets the initiative's in front ("Company cards UK/CA"), unless it says it already.
   */
  const inContext = (it: Item) => {
    const own = ownLabel(doc, it);
    const ini = own ? doc.initiatives.find((i) => i.id === it.initiativeId) : undefined;
    return ini && !own!.toLowerCase().includes(ini.title.toLowerCase()) ? `${ini.title} ${own}` : itemTitle(doc, it);
  };
  const spotsFor = (items: Item[]): Spot[] => items.filter(visible).map((it) => ({
    id: it.id,
    x: X(isMs(it) ? drawnDay(doc, it) : it.start),
    // A late phase is still open, so it covers the days up to today.
    w: isMs(it) ? 0 : X((overdue.has(it.id) ? Math.max(it.end, today) : it.end) + 1) - X(it.start),
    title: inContext(it), when: whenText(it), flags: flagText(it), color: colorsOf(it).border,
    launch: isMs(it), late: overdue.has(it.id),
  })).sort((a, b) => a.x - b.x);

  /**
   * Phases that run at the same time get their own lanes inside the row, instead of
   * being drawn over each other. Returns the row's new height and each item's lane.
   */
  const LANE = zh(LANE_H);
  const stack = (segs: Seg[], baseH: number, fixedLane?: (ids: string[]) => number | undefined, hard?: (ids: string[]) => boolean): { segs: Seg[]; h: number; laneOf: Map<string, number> } => {
    type El = { start: number; end: number; ids: string[]; segs: Seg[] };
    const els: El[] = [];
    const tails = segs.filter((g): g is Extract<Seg, { kind: 'tail' }> => g.kind === 'tail');
    for (const g of segs) {
      if (g.kind === 'bar') {
        // A late tail moves with its bar but takes no room: it is drawn underneath what follows.
        const tail = tails.find((t) => g.itemIds.includes(t.itemId));
        els.push({ start: g.x, end: g.x + g.w, ids: g.itemIds, segs: tail ? [g, tail] : [g] });
      } else if (g.kind === 'ms') {
        // A launch may touch the end of the bar before it.
        const label = g.showLabel ? 7 + (g.lead ?? 0) + g.label.length * 6.2 * k : 0;
        els.push({ start: g.cx, end: g.cx + g.size / 2 + label, ids: [g.itemId], segs: [g] });
      }
    }
    const placed = new Set(els.flatMap((e) => e.segs));
    const taken: Array<Array<[number, number]>> = [];
    const free = (l: number, a: number, b: number) => !(taken[l] ?? []).some(([x, y]) => a < y && x < b);
    const laneOf = new Map<string, number>();
    const out: Seg[] = segs.filter((g) => !placed.has(g));
    // Work with a set line goes first; the rest takes the first line where it fits. A set line that is
    // already taken there gives way to the next free one below, so nothing is drawn over something else
    // (only "one line" keeps the rest on its line on purpose: there the details are dropped).
    const queue = els.map((e) => ({ e, want: fixedLane?.(e.ids) }))
      .sort((p, q) => Number(p.want === undefined) - Number(q.want === undefined) || p.e.start - q.e.start);
    for (const { e, want } of queue) {
      let lane = want ?? 0;
      if (!(want !== undefined && hard?.(e.ids))) while (!free(lane, e.start, e.end)) lane++;
      (taken[lane] ??= []).push([e.start, e.end]);
      for (const id of e.ids) laneOf.set(id, lane);
      const dy = lane * LANE;
      for (const g of e.segs) out.push(g.kind === 'ms' ? { ...g, cy: g.cy + dy } : g.kind === 'bar' || g.kind === 'tail' ? { ...g, top: g.top + dy } : g);
    }
    // Keep the drawing order: tails under bars, launches on top.
    const order = { tail: 0, band: 0, note: 0, pill: 0, bar: 1, ms: 2 } as const;
    out.sort((a, b) => order[a.kind] - order[b.kind] || Number(isFixedMs(a)) - Number(isFixedMs(b)));
    return { segs: out, h: baseH + Math.max(0, taken.length - 1) * LANE, laneOf };
  };

  /**
   * A collapsed group as one quiet timeline: neutral bars for its stretches of work, with a break wherever the
   * work pauses for more than a week, and its launches as neutral diamonds. Colours are left out on purpose: collapsed, what matters is the span
   * and the key dates. Problems show as the dot next to the group's name, and in plan health.
   * The hover tooltip still lists everything running at each point.
   */
  const stacked = (inis: Initiative[], rowH: number): Seg[] => {
    type Run = { start: Day; end: Day; colors: Colors; ids: string[]; launch: boolean };
    const all: Run[] = [];
    for (const ini of inis) {
      if (ini.maybe) continue;
      for (const it of ini.items.filter(visible)) {
        all.push({ start: it.start, end: isMs(it) ? it.start : Math.max(it.end, !it.done && overdue.has(it.id) ? today : it.end), colors: colorsOf(it), ids: [it.id], launch: isMs(it) });
      }
      if (!ini.items.some(visible) && ini.window) all.push({ start: ini.window.start, end: ini.window.end, colors: DONE_COLORS, ids: [], launch: false });
    }
    const out: Seg[] = [];
    if (all.length) {
      const bandH = barH(rowH);
      const top = Math.round((rowH - bandH) / 2);
      const bar = (a: Day, b: Day, ids: string[]): Extract<Seg, { kind: 'bar' }> => ({
        kind: 'bar', x: X(a), w: Math.max(1, X(b + 1) - X(a)), top, h: bandH, itemIds: ids, label: '', tip: '',
        colors: DONE_COLORS, style: 'solid', soft: false, fixed: false, done: false, comments: 0, compact: true, ends: { l: true, r: true }, problem: false, neutral: true,
      });
      // One bar per stretch of work; a pause (more than a week with nothing running) splits it.
      const work = all.filter((r) => !r.launch).sort((p, q) => p.start - q.start);
      const stretches: Array<{ start: Day; end: Day; ids: string[] }> = [];
      for (const r of work) {
        const last = stretches[stretches.length - 1];
        if (last && r.start <= last.end + PAUSE_DAYS + 1) { last.end = Math.max(last.end, r.end); last.ids.push(...r.ids); }
        else stretches.push({ start: r.start, end: r.end, ids: [...r.ids] });
      }
      for (const st of stretches) out.push(bar(st.start, st.end, st.ids));
    }
    for (const ini of inis) {
      if (ini.maybe) continue;
      for (const it of ini.items.filter((x) => visible(x) && isMs(x))) {
        // Quiet grey, except an agreed date at risk: that is the one thing a summary must not hide.
        out.push({ ...msFor(it, rowH, true, 'none'), size: sz(10), neutral: !dateAtRisk(it) });
      }
    }
    return fixedOnTop(out);
  };

  const company = !!view.company;
  const needsAttention = (ini: Initiative) => {
    const t = initiativeStatus(doc, ini, issues, today).tone;
    return t === 'risk' || t === 'watch';
  };
  type Problem = { tone: 'risk' | 'watch'; text: string };
  const worstFirst = (a: Problem, b: Problem) => (a.tone === 'risk' ? 0 : 1) - (b.tone === 'risk' ? 0 : 1);
  /** Every problem with this work, worst first: blocked, then each error and warning on its items. */
  const problemsOf = (items: Item[], status: Status): Problem[] => {
    const ids = new Set(items.map((i) => i.id));
    const out: Problem[] = [];
    const hold = items.map((i) => held.get(i.id)).filter((b) => !!b);
    const own = hold.find((b) => b.direct);
    if (own) out.push({ tone: 'risk', text: `Blocked${own.initiative.blocked!.reason ? `: ${own.initiative.blocked!.reason}` : ''}` });
    else if (hold[0]) out.push({ tone: 'risk', text: `Waiting on ${hold[0].initiative.title}, which is blocked` });
    for (const x of issues) {
      if (x.kind === 'blocked' || !x.itemId || !ids.has(x.itemId) || !isProblem(x)) continue;
      if (!out.some((p) => p.text === x.title)) out.push({ tone: x.severity === 'error' ? 'risk' : 'watch', text: x.title });
    }
    // Not an issue as such, but still flagged (e.g. waiting on someone else).
    if (!out.length && (status.tone === 'risk' || status.tone === 'watch')) out.push({ tone: status.tone, text: status.text });
    return out.sort(worstFirst);
  };
  /** A row's dot: the worst colour among its problems (red over amber), and all of them listed in its tooltip. */
  const withProblems = (status: Status, problems: Problem[]): { status: Status; problems?: string[] } => (problems.length
    ? { status: { tone: problems[0]!.tone, text: status.tone === problems[0]!.tone ? status.text : problems[0]!.text }, problems: problems.map((p) => p.text) }
    : { status });
  const initiativeProblems = (ini: Initiative) => withProblems(initiativeStatus(doc, ini, issues, today), ini.maybe ? [] : problemsOf(ini.items, initiativeStatus(doc, ini, issues, today)));
  /** Goals and plans: every problem of every initiative under them, each named after its initiative. */
  const parentStatus = (inis: Initiative[], items: Item[]) => withProblems(statusOf(doc, items, issues, today),
    inis.filter((i) => !i.maybe).flatMap((ini) => problemsOf(ini.items, initiativeStatus(doc, ini, issues, today)).map((p) => ({ ...p, text: `${ini.title}: ${p.text}` }))).sort(worstFirst));
  // Undecided ideas always come last, wherever they are in the file.
  const undecidedLast = (vs: Vision[]) => [...vs.filter((v) => !isUndecidedVision(v)), ...vs.filter(isUndecidedVision)];
  // Company view: each plan's goals together, under its name (its undecided ideas last within it).
  // Passed in (the app knows each plan's team), else the plan's own `section` lines (exports, presentations).
  const sections = view.onlyVision ? null : view.sections?.length ? view.sections
    : doc.sections?.length ? doc.sections.map((x, i) => ({ id: `${slugify(x.title) || 'plan'}-${i + 1}`, title: x.title, visionIds: x.visionIds }))
    : null;
  const sectionOf = new Map<string, NonNullable<ViewState['sections']>[number]>();
  for (const sec of sections ?? []) for (const id of sec.visionIds) sectionOf.set(id, sec);
  const ordered = sections
    ? [...sections.flatMap((sec) => undecidedLast(sec.visionIds.map((id) => doc.visions.find((v) => v.id === id)).filter((v): v is Vision => !!v))),
      ...undecidedLast(doc.visions.filter((v) => !sectionOf.has(v.id)))]
    : undecidedLast(doc.visions);
  // Archived goals are put away: they come back with finished work (to bring them back), or when asked for by name.
  const visions = view.onlyVision ? ordered.filter((v) => v.id === view.onlyVision) : ordered.filter((v) => (view.onlyVisions ? view.onlyVisions.includes(v.id) : !v.archived || view.showDone));
  const keep = (ini: Initiative) => !finished(ini) && !(view.hideUndecided && ini.maybe) && (!view.attention || needsAttention(ini))
    && (!view.window || !!ini.maybe || ini.items.some(inWindow)) && (!only || ini.items.some((it) => only.has(it.id)));
  let lastSection: string | null = null;
  for (const v0 of visions) {
    const kept = v0.initiatives.filter(keep);
    const v = { ...v0, initiatives: kept };
    if (kept.length === 0 && (view.attention || v0.initiatives.length > 0)) continue;
    const sec = sectionOf.get(v0.id);
    if (sec && sec.id !== lastSection) {
      lastSection = sec.id;
      const key = `plan:${sec.id}`;
      const shut = isSectionFolded(view, key);
      const inis = sec.visionIds.flatMap((id) => doc.visions.find((x) => x.id === id)?.initiatives ?? []).filter(keep);
      const all = inis.flatMap((i) => i.items);
      const sh = sz(44);
      rows.push({
        key: `s:${sec.id}`, kind: 'section', depth: 0, y, h: sh, title: sec.title, canToggle: true, expanded: !shut, undecided: false, visionId: key,
        ...parentStatus(inis, all), segs: shut ? stacked(inis, sh) : [], spots: shut ? spotsFor(all) : undefined, itemIds: all.map((it) => it.id), line: -1,
      });
      if (shut) for (const it of all) itemY.set(it.id, y + sh / 2);
      y += sh;
    }
    if (sec && isSectionFolded(view, `plan:${sec.id}`)) continue;
    const undecided = isUndecidedVision(v);
    const items = v.initiatives.flatMap((i) => i.items);
    const canToggle = !overview(view.zoom);
    const expanded = canToggle && !isCollapsed(view, v.id);
    const h = RH.vision;
    let segs: Seg[];
    let spots: Spot[] | undefined;
    if (overview(view.zoom)) {
      spots = spotsFor(items);
      segs = span(items, h, `${v.title}`, 'full');
      if (undecided) segs.push(...undecidedBand(v.initiatives, h));
    } else if (undecided && !expanded) {
      segs = undecidedBand(v.initiatives, h);
    } else if (expanded) {
      // Expanded: the children's rows carry the timeline, so the vision row stays empty.
      segs = [];
    } else {
      // Collapsed: a thin bar per initiative, stacked in the row, each in its phases' colours.
      segs = stacked(v.initiatives, h);
      spots = spotsFor(items);
    }
    rows.push({
      key: `v:${v.id}`, kind: 'vision', depth: 0, y, h, title: v.title, description: v.description, canToggle, expanded, undecided, visionId: v.id,
      ...(undecided ? { status: { tone: 'maybe', text: 'Ideas we have not committed to yet' } as Status } : parentStatus(v.initiatives, items)), segs, spots, itemIds: items.map((it) => it.id), line: v.line,
    });
    if (!expanded) for (const it of items) { itemY.set(it.id, y + h / 2); collapsedIn.set(it.id, v.id); }
    y += h;
    if (!expanded) continue;
    for (const ini of v.initiatives) {
      const week = phaseRows(view.zoom);
      const baseH = ini.maybe ? RH.initiative : week ? RH.task : RH.initiative;
      let ih = baseH;
      let laneOf = new Map<string, number>();
      let lanesInfo: Row['lanes'];
      let isegs: Seg[];
      if (ini.maybe) {
        const b = band(ini, ih, Math.round((ih - zh(22)) / 2), zh(22), true);
        isegs = b ? [b] : [{ kind: 'note', x: (X(today) + 12), y: ih / 2 + 4 * k, text: 'No date yet' }];
      } else if (view.editable && !company && !ini.items.length && !ini.window) {
        isegs = [{ kind: 'note', x: (X(today) + 12), y: ih / 2 + 4 * k, text: 'Double-click in this row to add a phase' }];
      } else if (!ini.items.some(visible) && ini.window) {
        // A timeframe and no phases yet: one plain bar.
        const b = windowBand(ini, baseH, 'window');
        isegs = b ? [b] : [];
      } else if (company) {
        // Company view: months summarise each initiative; weeks show its phases, in lanes where they overlap.
        if (week) ({ segs: isegs, h: ih, laneOf } = stack(segsFor(ini.items, baseH, false), baseH));
        else isegs = span(ini.items, ih, ini.title, 'short', `#${ini.id}`);
      } else if (week) isegs = []; // Week: its phase rows below carry the timeline.
      else {
        const mode = ini.lanes ?? doc.lanes;
        // Each phase is its own bar (so it can be dragged), unless everything is kept on one line.
        const flat = segsFor(ini.items, baseH, false, false, mode === 'one' && !ini.items.some((it) => it.lane));
        // What "auto" would need: more than one lane means phases overlap.
        const overlaps = stack(flat, baseH).h > baseH;
        // Lines someone chose by dragging (`lane 2`), counted from 0 here.
        const pinned = (ids: string[]) => {
          const ls = ids.map((id) => doc.itemById.get(id)?.lane).filter((n): n is number => !!n);
          return ls.length ? Math.min(...ls) - 1 : undefined;
        };
        if (mode === 'one') {
          if (ini.items.some((it) => it.lane)) ({ segs: isegs, h: ih, laneOf } = stack(flat, baseH, (ids) => pinned(ids) ?? 0, (ids) => pinned(ids) === undefined));
          else isegs = flat;
        } else if (mode === 'auto') ({ segs: isegs, h: ih, laneOf } = stack(flat, baseH, pinned));
        else {
          // A lane for each phase, in the order they start; a launch joins the lane of what it follows.
          const bars = ini.items.filter((it) => visible(it) && !isMs(it)).sort((a, b) => a.start - b.start);
          const laneOfItem = new Map(bars.map((it, n) => [it.id, n]));
          for (const it of ini.items.filter((x) => visible(x) && isMs(x))) {
            const prev = it.after.map((a) => laneOfItem.get(a)).find((n) => n !== undefined);
            laneOfItem.set(it.id, prev ?? Math.max(0, bars.length - 1));
          }
          ({ segs: isegs, h: ih, laneOf } = stack(flat, baseH, (ids) => pinned(ids) ?? Math.min(...ids.map((id) => laneOfItem.get(id) ?? 0))));
        }
        isegs = joinTouching(isegs, (a, b) => !!doc.itemById.get(b)?.after.includes(a));
        // Lines added by hand (`lanes 3`) stay, even while nothing is on them.
        ih = Math.max(ih, baseH + ((ini.laneCount ?? 1) - 1) * LANE);
        const count = Math.round((ih - baseH) / LANE) + 1;
        const placed: Record<string, number> = {};
        for (const it of ini.items) if (visible(it)) placed[it.id] = laneOf.get(it.id) ?? 0;
        const used = Array.from({ length: count }, (_, n) => Object.values(placed).includes(n));
        lanesInfo = { mode, own: !!ini.lanes, count, overlaps, placed, used };
        // The timeframe from the heading, as a faint track behind the phases.
        const track = windowBand(ini, ih, 'track');
        if (track) isegs = [track, ...isegs];
      }
      // Launch labels that fit. A blocked initiative needs no mark of its own here: its work is red, and its name says why.
      isegs = placeLabels(isegs, k);
      rows.push({
        key: `i:${ini.id}`, kind: 'initiative', depth: 1, y, h: ih, title: ini.title, description: ini.description, canToggle: false, expanded: false, undecided: !!ini.maybe, blocked: ini.blocked?.reason, lanes: lanesInfo,
        visionId: v.id, initiativeId: ini.id, ...initiativeProblems(ini), segs: isegs, line: ini.line,
      });
      if (!week || company) for (const it of ini.items) itemY.set(it.id, y + baseH / 2 + (laneOf.get(it.id) ?? 0) * LANE);
      y += ih;
      if (week && !ini.maybe && !company) {
        for (const it of ini.items.filter(visible)) {
          const th = RH.task;
          rows.push({
            key: `t:${it.id}`, kind: 'task', depth: 2, y, h: th, title: ownLabel(doc, it) ?? phaseOf(it).name, canToggle: false, expanded: false, undecided: false,
            visionId: v.id, initiativeId: ini.id, itemId: it.id, phaseColor: colorsOf(it),
            segs: isMs(it) ? [msFor(it, th, false, 'none')] : segsFor([it], th, false, true), line: it.line,
          });
          itemY.set(it.id, y + th / 2);
          y += th;
        }
      }
    }
    if (view.editable && !company && !undecided && !view.onlyVision && !overview(view.zoom)) {
      rows.push({ key: `a:${v.id}`, kind: 'add', addTo: v.id, depth: 1, y, h: sz(34), title: 'Add initiative', canToggle: false, expanded: false, undecided: false, visionId: v.id, segs: [], line: -1 });
      y += sz(34);
    }
  }
  if (view.editable && !company && !view.onlyVision && !overview(view.zoom)) {
    rows.push({ key: 'a:+', kind: 'add', addTo: null, depth: 0, y, h: sz(40), title: 'Add a goal', canToggle: false, expanded: false, undecided: false, visionId: '', segs: [], line: -1 });
    y += sz(40);
  }

  const width = X(end + 1);
  let height = y;
  const deps: Dep[] = [];
  const summarised = company && view.zoom === 'month';
  const seen = new Set<string>();
  /** Where each phase and launch is drawn, for its links to leave from and arrive at. */
  const shapes = new Map<string, DepShape>();
  for (const r of rows) {
    for (const g of r.segs) {
      if (g.kind === 'bar' && !g.compact) {
        for (const id of g.itemIds) {
          const it = doc.itemById.get(id);
          if (it) shapes.set(id, { ms: false, l: X(it.start), r: X(it.end + 1), cy: r.y + g.top + g.h / 2, top: r.y + g.top, bottom: r.y + g.top + g.h });
        }
      } else if (g.kind === 'ms' && g.showLabel) {
        // A diamond reaches about 0.7 of its side above, below and either side of its centre.
        const half = Math.round(g.size * 0.72);
        const cy = r.y + g.cy;
        shapes.set(g.itemId, { ms: true, l: g.cx - half, r: g.cx + half, cy, top: cy - half, bottom: cy + half, rightOpen: !!g.lead });
      }
    }
  }
  /** What a line should keep off: bars, launches with their labels, notes and labelled timeframes. */
  const obstacles: Box[] = [];
  for (const r of rows) {
    for (const g of r.segs) {
      if (g.kind === 'bar' || g.kind === 'pill' || (g.kind === 'band' && g.variant !== 'track')) obstacles.push({ x: g.x, y: r.y + g.top, w: g.w, h: g.h });
      else if (g.kind === 'ms') {
        // The diamond and its label apart: a line may leave the diamond's right corner, but not run through the label.
        const y = r.y + g.cy - g.size / 2 - 1;
        obstacles.push({ x: g.cx - g.size / 2 - 1, y, w: g.size + 2, h: g.size + 2 });
        // A label raised above the lines that leave the right corner (see Marks) only covers the upper half.
        if (g.showLabel) obstacles.push({ x: msLabelX(g, k), y: g.lead ? r.y + g.cy - 14 * k : y, w: msRight(g, k) - msLabelX(g, k), h: g.lead ? 12 * k : g.size + 2 });
      } else if (g.kind === 'note') obstacles.push({ x: g.x, y: r.y + g.y - 11 * k, w: g.text.length * 6.2 * k, h: 14 * k });
    }
  }
  /** Between rows, and between the lines of a row with several: where a line can run along without crossing work. */
  /** The straight pieces of the lines drawn so far: later lines keep off them so each can be followed. */
  const drawn: Drawn[] = [];
  const laneGaps: number[] = [];
  for (const r of rows) {
    laneGaps.push(r.y);
    const n = r.lanes?.count ?? 1;
    for (let i = 1; i < n; i++) laneGaps.push(r.y + (r.h / n) * i);
  }
  /** The way a line heads as it arrives through each kind of side, as "dx,dy" (to tell which side a line used). */
  const DIR_OF: Record<string, 'right' | 'left' | 'down' | 'up'> = { '1,0': 'right', '-1,0': 'left', '0,1': 'down', '0,-1': 'up' };
  /** The links to draw, by the work that waits: routed together, so the lines into one item can join. */
  const pending = new Map<string, Array<{ from: string; to: string; blocked: boolean; s: string; ss: DepShape; ts: DepShape; slack?: number; done?: boolean; far?: boolean }>>();
  if (!overview(view.zoom)) {
    for (const t of doc.items) {
      for (const sid of t.after) {
        const s = doc.itemById.get(sid);
        if (!s || !visible(s) || !visible(t)) continue;
        // Summarised initiatives only show links between initiatives.
        if (summarised && s.initiativeId === t.initiativeId) continue;
        // A collapsed group shows no links, to or from it: it's a summary, not the place to trace work.
        if (collapsedIn.has(s.id) || collapsedIn.has(t.id)) continue;
        const y1 = itemY.get(s.id);
        const y2 = itemY.get(t.id);
        if (y1 === undefined || y2 === undefined) continue;
        const from = summarised ? `#${s.initiativeId}` : s.id;
        const to = summarised ? `#${t.initiativeId}` : t.id;
        if (seen.has(`${from}>${to}`)) continue;
        seen.add(`${from}>${to}`);
        const blocked = held.has(s.id) && held.has(t.id);
        const slack = summarised ? undefined : t.start - earliestAfter(doc, s, t);
        const goalOf = (x: Item) => doc.initiatives.find((i) => i.id === x.initiativeId)?.visionId;
        // Only links that would run a long way (about half a screen, a dozen rows or more) become chips: a short one is
        // easier to follow as a line, even across goals.
        const far = !summarised && goalOf(s) !== goalOf(t) && Math.abs(y1 - y2) > 400 * k;
        const done = summarised ? undefined : s.done;
        // Links to or from finished work stay in the plan, and still light up what's related, but aren't drawn: noise.
        if (s.done || t.done) { deps.push({ from, to, blocked, d: '', hidden: true, slack, done }); continue; }
        const ss = shapes.get(s.id) ?? (isMs(s) ? msShape(X(drawnDay(doc, s)), y1, 9) : { ms: false, l: X(s.start), r: X(s.end + 1), cy: y1, top: y1 - 9, bottom: y1 + 9 });
        const ts = shapes.get(t.id) ?? (isMs(t) ? msShape(X(drawnDay(doc, t)), y2, 9) : { ms: false, l: X(t.start), r: X(t.end + 1), cy: y2, top: y2 - 9, bottom: y2 + 9 });
        // Neighbours on the same line that touch already read as one after the other; a line would only cross the bar.
        // The link is kept (undrawn) so selecting one still highlights the other.
        if (!summarised && y1 === y2 && ts.l - ss.r < 4 && ts.l >= ss.l) { deps.push({ from, to, blocked, d: '', touching: true, slack, done }); continue; }
        const group = pending.get(t.id) ?? [];
        group.push({ from, to, blocked, s: s.id, ss, ts, slack, done, far });
        pending.set(t.id, group);
      }
    }
    // Lines into the same work arrive together: they share one way in (its start, top or bottom: whichever suits them
    // all best), so they join into one line just before it and read as "these feed that". Lines from or into the
    // same work may share a path; other lines keep off each other.
    for (const [tid, group] of pending) {
      const ts = group[0]!.ts;
      const free = (g: (typeof group)[number]) => routeDep(g.ss, ts, { obstacles, lanes: laneGaps, drawn, from: g.s, to: tid });
      const push = (g: (typeof group)[number], route: NonNullable<ReturnType<typeof routeDep>>) => {
        const far = g.far && route.pts.length > 1 ? (() => {
          const s = doc.itemById.get(g.s)!, t = doc.itemById.get(tid)!;
          const [a, b] = [route.pts[0]!, route.pts[1]!];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          return {
            fromLabel: `${cut(inContext(s))} · ${formatShort(isEvent(doc, s) ? s.start : s.end)}`,
            toLabel: `${cut(inContext(t))} · ${formatShort(t.start)}`,
            start: { x: a[0], y: a[1], dx: (b[0] - a[0]) / len, dy: (b[1] - a[1]) / len },
          };
        })() : undefined;
        deps.push({ from: g.from, to: g.to, blocked: g.blocked, d: route.d, mid: route.mid, end: route.end, slack: g.slack, done: g.done, far });
        for (let j = 1; j < route.pts.length; j++) drawn.push({ a: route.pts[j - 1]!, b: route.pts[j]!, from: g.s, to: tid });
      };
      // A line that can go straight (one piece, no corners) does: nothing reads more simply. On a launch, the corner it
      // arrives at is then its own (it may meet the diamond a little off the corner), and other lines come in another way.
      const rest: typeof group = [];
      const taken = new Set<'right' | 'left' | 'down' | 'up'>();
      for (const g of group) {
        const own = group.length > 1 ? free(g) : null;
        if (own && own.pts.length === 2 && own.crossings === 0) { push(g, own); if (ts.ms) taken.add(DIR_OF[`${Math.round(own.end.dx)},${Math.round(own.end.dy)}`]!); } else rest.push(g);
      }
      // Each other line takes its own best side. A side has one connection point, so lines that pick the same side
      // meet there and join; a side a straight line arrives at stays its own.
      for (const g of rest) {
        const r = routeDep(g.ss, ts, { obstacles, lanes: laneGaps, drawn, from: g.s, to: tid, avoid: [...taken] }) ?? free(g);
        if (r) push(g, r);
      }
    }
  }

  const months = unitsBetween(start, end, ppd, view.zoom, today, doc.yearStart);
  const todayX = today >= start && today <= end ? X(today) + Math.round(ppd / 2) : null;
  const freezes: Layout['freezes'] = [];
  // Quarters is the long view: a freeze of a week or two is noise there.
  for (const f of overview(view.zoom) ? [] : doc.freezes) {
    if (f.end < start || f.start > end) continue;
    const fx = X(f.start);
    const fw = X(f.end + 1) - fx;
    if (fw < 2) continue;
    // For some goals only: from the top of the first of their rows to the bottom of the last (rows in between that
    // belong to other goals are covered too; goals are written together).
    const mine = f.visionIds ? rows.filter((r) => r.kind !== 'section' && f.visionIds!.includes(r.visionId)) : rows;
    if (!mine.length) continue;
    let top = f.visionIds ? mine[0]!.y + 2 : 0;
    let bottom = f.visionIds ? mine[mine.length - 1]!.y + mine[mine.length - 1]!.h - 2 : height;
    const when = f.start === f.end ? formatShort(f.start) : `${formatShort(f.start)} – ${formatShort(f.end)}`;
    const lines = wrapLabel(f.name, fw, 11 * k, 3);
    const label = freezeLabel(fx, fw, lines, k);
    // Its name goes in the first of its rows with nothing under it, so it never sits on a bar. When every row is busy,
    // a freeze for everyone gets a strip of its own below the last row; a team's (company view) reaches up over its
    // plan's heading band; one for some goals keeps it at its top.
    const free = rows.find((r) => r.y >= top - 2 && r.y + r.h <= bottom + 2 && r.h >= label.h && !rowBusy(r, label.hitX, label.hitX + label.hitW, k));
    const heading = rows.find((r) => r.kind === 'section' && Math.abs(r.y + r.h - (top - 2)) < 1 && !r.segs.length);
    if (free) label.y = free.y + (free.h - label.h) / 2;
    else if (!f.visionIds) { label.y = height + 4 * k; bottom += label.h + 8 * k; }
    else if (heading) { top = heading.y + 2; label.y = heading.y + (heading.h - label.h) / 2; }
    else label.y = top + 3 * k;
    const h = bottom - top;
    freezes.push({ line: f.line, x: fx, w: fw, top, h, lines, tip: `${f.name} · ${when} · no releases`, label });
  }
  // A strip added below the rows makes the chart that much taller, and every freeze for everyone runs down to its end.
  const fullTo = Math.max(height, ...freezes.map((f) => f.top + f.h));
  for (let i = 0; i < freezes.length; i++) if (!doc.freezes.find((d) => d.line === freezes[i]!.line)?.visionIds) freezes[i]!.h = fullTo - freezes[i]!.top;
  height = fullTo;
  return { zoom: view.zoom, rows, width, height, ppd, start, end, months, todayX, freezes, deps, itemY, doneLanes, yearStart: doc.yearStart, yearMarks: yearMarksBetween(start, end, ppd, view.zoom), scale: k, rowH: RH, laneH: LANE,
    rangeEnd: doc.range && !view.window && !picked.length ? doc.range.end : undefined };
}

function yearMarksBetween(start: Day, end: Day, ppd: number, zoom: Zoom): Layout['yearMarks'] {
  if (!phaseRows(zoom)) return [];
  const out: Layout['yearMarks'] = [];
  for (let y = ymd(start).year + 1; dayFromYMD(y, 0, 1) <= end; y++) out.push({ x: Math.round((dayFromYMD(y, 0, 1) - start) * ppd), year: y });
  return out;
}

/** The columns along the top: days, weeks, months, or quarters (of the plan’s year), by zoom. */
function unitsBetween(start: Day, end: Day, ppd: number, zoom: Zoom, today: Day, yearStart = 0): Layout['months'] {
  const X = (d: Day) => Math.round((Math.max(start, d) - start) * ppd);
  const out: Layout['months'] = [];
  const push = (from: Day, next: Day, label: string) => {
    out.push({ x: X(from), w: X(next) - X(from), label, current: today >= from && today < next });
  };
  if (zoom === 'day') {
    for (let d = start; d <= end; d++) {
      const { date, month0 } = ymd(d);
      // A day's column is narrow: the 1st carries the month's name instead of its number.
      push(d, d + 1, date === 1 ? MONTHS[month0]! : String(date));
    }
    return out;
  }
  if (zoom === 'week') {
    // Weeks start on Monday.
    let w = start - ((ymd(start).weekday + 6) % 7);
    for (; w <= end; w += 7) {
      // ISO week number: the week that holds the year's first Thursday is week 1.
      const thursday = w + 3;
      const thYear = ymd(thursday).year;
      const week = Math.floor((thursday - dayFromYMD(thYear, 0, 1)) / 7) + 1;
      push(w, w + 7, `W${week}`);
    }
    return out;
  }
  if (zoom === 'quarter') {
    // Back to the start of the quarter that holds `start`.
    const { month0 } = ymd(start);
    let q = addMonths(start, -((month0 - yearStart + 12) % 3));
    for (; q <= end; q = addMonths(q, 3)) {
      const { month0: m, year } = ymd(q);
      const n = Math.floor(((m - yearStart + 12) % 12) / 3) + 1;
      // A financial year is named after the calendar year it ends in.
      const label = yearStart === 0 ? `Q${n} ${year}` : `Q${n} FY${String(m >= yearStart ? year + 1 : year).slice(2)}`;
      push(q, addMonths(q, 3), label);
    }
    return out;
  }
  for (let m = addMonths(start, 0); m <= end; m = addMonths(m, 1)) {
    const { month0, year } = ymd(m);
    const label = MONTHS_LONG[month0]!;
    push(m, addMonths(m, 1), month0 === 0 ? `${label} '${String(year).slice(2)}` : label);
  }
  return out;
}

/** The last day of the quarter (of the plan's year) that holds `day`. */
function quarterEnd(day: Day, yearStart: number): Day {
  return addMonths(day, 3 - ((ymd(day).month0 - yearStart + 12) % 3)) - 1;
}

/**
 * Stretch a layout to fill the space it's shown in: whole months are added after the plan's end
 * until the timeline is at least `width` wide, and the chart is at least `height` tall so grid
 * lines run to the bottom. Rows and bars don't move. In quarters, where a screen holds years, a plan with its own
 * `range` only runs on to the end of the range's last quarter (it asked for that stretch of time), and the rest of
 * the space stays empty. Months and weeks keep filling, so there's room to drag work past the end.
 */
export function fillLayout(layout: Layout, width: number, height: number): Layout {
  const out = { ...layout, height: Math.max(layout.height, height) };
  if (width <= layout.width) return out;
  const cap = layout.rangeEnd === undefined || !overview(layout.zoom) ? Infinity : quarterEnd(layout.rangeEnd, layout.yearStart);
  let end = layout.end;
  while (Math.round((end + 1 - layout.start) * layout.ppd) < width && end < cap) end = addMonths(end + 1, 1) - 1;
  if (end === layout.end) return out;
  // The current column keeps its highlight; there's no "today" to work out again.
  const current = layout.months.find((m) => m.current);
  const months = unitsBetween(layout.start, end, layout.ppd, layout.zoom, Number.NaN, layout.yearStart)
    .map((m) => (current && m.x === current.x ? { ...m, current: true } : m));
  return { ...out, end, months, yearMarks: yearMarksBetween(layout.start, end, layout.ppd, layout.zoom), width: Math.round((end + 1 - layout.start) * layout.ppd) };
}


/** Where each bar and launch is drawn (chart coordinates), with the ids of the work it stands for. Launches include their date label. */
export function segBoxes(layout: Layout): Array<{ ids: string[]; box: Box }> {
  const out: Array<{ ids: string[]; box: Box }> = [];
  for (const r of layout.rows) {
    for (const g of r.segs) {
      if (g.kind === 'bar') out.push({ ids: g.itemIds, box: { x: g.x, y: r.y + g.top, w: g.w, h: g.h } });
      else if (g.kind === 'ms') {
        const x = g.cx - g.size / 2 - 2;
        out.push({ ids: [g.itemId], box: { x, y: r.y + g.cy - g.size / 2 - 2, w: msRight(g, layout.scale) - x, h: g.size + 4 } });
      }
    }
  }
  return out;
}

/** Points along a dependency line's path (absolute M, L, H, V, Q and C commands), for keeping cards off it. */
export function pathPoints(d: string, steps = 8): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  let x = 0, y = 0;
  const line = (nx: number, ny: number) => { for (let i = 1; i <= steps; i++) out.push({ x: x + (nx - x) * (i / steps), y: y + (ny - y) * (i / steps) }); x = nx; y = ny; };
  for (const [, cmd, args] of d.matchAll(/([MLHVQC])([^MLHVQC]*)/g)) {
    const n = (args!.match(/-?[\d.]+/g) ?? []).map(Number);
    if (cmd === 'M') { x = n[0]!; y = n[1]!; out.push({ x, y }); }
    else if (cmd === 'L') line(n[0]!, n[1]!);
    else if (cmd === 'H') line(n[0]!, y);
    else if (cmd === 'V') line(x, n[0]!);
    else if (cmd === 'Q') {
      const [bx, by, ex, ey] = n as [number, number, number, number];
      for (let i = 1; i <= steps; i++) { const t = i / steps, u = 1 - t; out.push({ x: u * u * x + 2 * u * t * bx + t * t * ex, y: u * u * y + 2 * u * t * by + t * t * ey }); }
      x = ex; y = ey;
    } else if (cmd === 'C') {
      const [b1x, b1y, b2x, b2y, ex, ey] = n as [number, number, number, number, number, number];
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, u = 1 - t;
        out.push({ x: u * u * u * x + 3 * u * u * t * b1x + 3 * u * t * t * b2x + t * t * t * ex, y: u * u * u * y + 3 * u * u * t * b1y + 3 * u * t * t * b2y + t * t * t * ey });
      }
      x = ex; y = ey;
    }
  }
  return out;
}

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * Where a card about `target` goes: next to it (below, above, right or left), wherever it covers the least of what
 * matters. `avoid` are things to keep clear, weighted (the work linked to the selection counts most); `view` is the
 * part of the chart on screen, and `bounds` the whole chart. Ties go to the earlier spot, so it settles under the
 * target when nothing is in the way.
 */
export function placeCard(target: Box, size: { w: number; h: number }, avoid: Array<Box & { weight: number }>, view: Box, bounds: { w: number; h: number }): { x: number; y: number } {
  const gap = 8;
  const { w, h } = size;
  const right = target.x + target.w;
  const below = target.y + target.h + gap;
  const above = target.y - h - gap;
  const spots = [
    { x: target.x, y: below }, { x: right - w, y: below },
    { x: target.x, y: above }, { x: right - w, y: above },
    { x: right + gap * 1.5, y: target.y - 12 }, { x: target.x - w - gap * 1.5, y: target.y - 12 },
    { x: right + gap * 1.5, y: target.y + target.h / 2 - h / 2 }, { x: target.x - w - gap * 1.5, y: target.y + target.h / 2 - h / 2 },
    { x: right + gap * 1.5, y: target.y + target.h - h + 12 }, { x: target.x - w - gap * 1.5, y: target.y + target.h - h + 12 },
  ];
  const clampTo = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
  let best = { x: 0, y: 0 };
  let bestScore = Infinity;
  spots.forEach((s, i) => {
    // Kept on screen where it fits, and always inside the chart.
    let x = w <= view.w ? clampTo(s.x, view.x + gap, view.x + view.w - w - gap) : s.x;
    let y = h <= view.h ? clampTo(s.y, view.y + gap, view.y + view.h - h - gap) : s.y;
    x = clampTo(x, gap, Math.max(gap, bounds.w - w - gap));
    y = Math.max(0, y);
    const card = { x, y, w, h };
    let score = i * 40 + overlap(card, { ...target, x: target.x - 4, y: target.y - 4, w: target.w + 8, h: target.h + 8 }) * 50;
    for (const a of avoid) score += overlap(card, a) * a.weight;
    score += (w * h - overlap(card, view)) * 3;
    if (score < bestScore) { bestScore = score; best = { x, y }; }
  });
  return best;
}

const msShape = (cx: number, cy: number, half: number): DepShape => ({ ms: true, l: cx - half, r: cx + half, cy, top: cy - half, bottom: cy + half });

export interface FreezeLabel { x: number; y: number; h: number; anchor: 'start' | 'middle'; hitX: number; hitW: number }

/** Where a freeze's name goes across: a wide freeze puts it at its left edge, where it's in view; a narrow one centres it. */
function freezeLabel(fx: number, fw: number, lines: string[], k: number): FreezeLabel {
  const textW = Math.max(...lines.map((l) => l.length)) * 6.2 * k;
  const atStart = lines.length === 1 && fw > textW + 40 * k;
  const x = atStart ? fx + 10 * k : fx + fw / 2;
  const hitX = atStart ? fx + 4 * k : Math.max(fx + 2, x - textW / 2 - 6 * k);
  return { x, y: 0, h: (lines.length * 13 + 4) * k, anchor: atStart ? 'start' : 'middle', hitX, hitW: Math.max(1, Math.min(fw - 4, textW + 12 * k)) };
}

/** Whether a row draws anything between x = a and x = b (a launch's name included). */
function rowBusy(r: Row, a: number, b: number, k: number): boolean {
  return r.segs.some((g) => {
    if (g.kind === 'ms') {
      const right = g.cx + g.size / 2 + (g.showLabel ? (g.lead ?? 0) + 8 * k + g.label.length * 6.2 * k : 0);
      return g.cx - g.size / 2 < b && right > a;
    }
    if (g.kind === 'note') return g.x < b && g.x + g.text.length * 6.2 * k > a;
    return g.x < b && g.x + g.w > a;
  });
}
