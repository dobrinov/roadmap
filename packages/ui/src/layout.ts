import {
  type Day, type Doc, type Initiative, type Issue, type Item, type Status, type Vision,
  MONTHS, MONTHS_LONG, addMonths, docRange, docToday, formatShort, initiativeStatus, itemTitle,
  phaseColors, statusOf, ymd,
} from '@gantt/core';

export type Zoom = 'week' | 'month' | 'quarter';

export interface ViewState {
  zoom: Zoom;
  /** Vision ids that are expanded (default: everything except undecided). */
  collapsed: Record<string, boolean>;
  hiddenPhases: Record<string, boolean>;
  /** Only show this vision (presentation slides). */
  onlyVision?: string;
  /** Company view: visions are teams, initiatives are summarised as one bar each. */
  company?: boolean;
  /** Only initiatives that are at risk or need watching. */
  attention?: boolean;
  /** Show initiatives whose work is all done. Hidden by default; done items in active initiatives always show, greyed out. */
  showDone?: boolean;
}

export const PX_PER_DAY: Record<Zoom, number> = { week: 14, month: 5, quarter: 2.4 };

export interface Colors { fill: string; border: string; text: string; soft: string }

export type Seg =
  | { kind: 'bar'; x: number; w: number; top: number; h: number; itemIds: string[]; label: string; tip: string; colors: Colors; style: 'solid' | 'dashed' | 'hatched'; soft: boolean; fixed: boolean; done: boolean; comments: number; compact: boolean }
  | { kind: 'ms'; cx: number; cy: number; size: number; itemId: string; label: string; tip: string; colors: Colors; tentative: boolean; fixed: boolean; done: boolean; showLabel: boolean }
  | { kind: 'tail'; x: number; w: number; top: number; h: number; itemId: string; label: string; tip: string }
  | { kind: 'pill'; x: number; w: number; top: number; h: number; tone: Status['tone']; tip: string; pickId?: string }
  | { kind: 'band'; x: number; w: number; top: number; h: number; label: string; tip: string }
  | { kind: 'note'; x: number; y: number; text: string };

export interface Row {
  key: string;
  kind: 'vision' | 'initiative' | 'task';
  depth: 0 | 1 | 2;
  y: number;
  h: number;
  title: string;
  status?: Status;
  canToggle: boolean;
  expanded: boolean;
  undecided: boolean;
  visionId: string;
  initiativeId?: string;
  itemId?: string;
  phaseColor?: Colors;
  segs: Seg[];
  line: number;
}

export interface Dep {
  /** Item ids, or "#<initiative id>" when the chart summarises initiatives. */
  from: string;
  to: string;
  d: string;
  arrow: string;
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
  deps: Dep[];
  itemY: Map<string, number>;
  /** Initiatives whose work is all done (hidden unless `showDone`). */
  doneLanes: number;
}

const ROW_H = { vision: 44, initiative: 36, task: 30 };

const DONE_COLORS: Colors = phaseColors('slate');

export function isUndecidedVision(v: Vision): boolean {
  return v.initiatives.length > 0 && v.initiatives.every((i) => !!i.maybe);
}

export function defaultView(doc: Doc, zoom: Zoom = 'month'): ViewState {
  const collapsed: Record<string, boolean> = {};
  for (const v of doc.visions) if (isUndecidedVision(v)) collapsed[v.id] = true;
  return { zoom, collapsed, hiddenPhases: {} };
}

function charsFit(width: number, fontPx = 11): number {
  return Math.floor((width - 14) / (fontPx * 0.56));
}

export function fitLabel(text: string, width: number, fontPx = 11): string {
  const n = charsFit(width, fontPx);
  if (n < 3) return '';
  return text.length <= n ? text : `${text.slice(0, Math.max(1, n - 1))}…`;
}

export function computeLayout(doc: Doc, view: ViewState, issues: Issue[], comments: Record<string, number> = {}): Layout {
  const ppd = PX_PER_DAY[view.zoom];
  const hideDone = !view.showDone;
  /** An initiative whose every item is done: its whole swimlane is hidden unless done work is shown. */
  const isFinished = (ini: Initiative) => !ini.maybe && ini.items.length > 0 && ini.items.every((it) => it.done);
  const finished = (ini: Initiative) => hideDone && isFinished(ini);
  const doneLanes = doc.initiatives.filter(isFinished).length;
  const openItems = hideDone ? doc.initiatives.filter((i) => !finished(i)).flatMap((i) => i.items) : doc.items;
  // Trim the timeline to what's left, so finished months don't take up the left of the chart.
  const range = docRange(hideDone && openItems.length ? { ...doc, items: openItems } : doc);
  const start = range.start;
  const end = range.end;
  const X = (d: Day) => Math.round((d - start) * ppd);
  const today = docToday(doc);
  const visible = (it: Item) => !view.hiddenPhases[it.phase];
  /** Done work in an active initiative stays on its line, greyed out. */
  const colorsOf = (it: Item) => (it.done ? DONE_COLORS : phaseColors(phaseOf(it).color));
  const phaseOf = (it: Item) => doc.phaseById.get(it.phase)!;
  const isMs = (it: Item) => phaseOf(it).style === 'milestone';
  const overdue = new Set(issues.filter((i) => i.kind === 'overdue').map((i) => i.itemId));

  const rows: Row[] = [];
  const itemY = new Map<string, number>();
  let y = 0;

  const whenText = (it: Item) => (isMs(it) || it.start === it.end
    ? `${formatShort(it.start)}${it.tentative ? ' (tentative)' : ''}`
    : `${formatShort(it.start)} – ${it.softEnd ? '~' : ''}${formatShort(it.end)}`);
  const flagText = (it: Item) => [it.fixed ? 'fixed date' : '', it.done ? 'done' : ''].filter(Boolean).join(', ');

  const barFor = (group: Item[], rowH: number, compact: boolean, detail: boolean): Seg => {
    const it = group[0]!;
    const ph = phaseOf(it);
    const x = X(it.start);
    const w = Math.max(6, X(it.end + 1) - x);
    const h = compact ? 6 : rowH >= 36 ? 22 : 18;
    const titles = group.map((g) => itemTitle(doc, g));
    const short = group.map((g) => g.label ?? ph.name).join(' + ');
    const label = detail ? `${short} · ${whenText(it)}` : short;
    const flags = flagText(it);
    const allDone = group.every((g) => g.done);
    return {
      kind: 'bar', x, w, top: Math.round((rowH - h) / 2), h, itemIds: group.map((g) => g.id),
      label: compact ? '' : fitLabel(label, w), tip: `${titles.join(' + ')} · ${whenText(it)}${flags ? ` · ${flags}` : ''}`,
      colors: allDone ? DONE_COLORS : phaseColors(ph.color), style: ph.style === 'milestone' || allDone ? 'solid' : ph.style, soft: it.softEnd && !allDone,
      fixed: group.some((g) => g.fixed), done: allDone,
      comments: group.reduce((n, g) => n + (comments[g.id] ?? 0), 0), compact,
    };
  };
  const msFor = (it: Item, rowH: number, compact: boolean, named: boolean): Seg => {
    const ph = phaseOf(it);
    const size = compact ? 8 : 12;
    const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
    const name = named ? `${it.label ?? `${ini?.title ?? ''} ${ph.name}`.trim()} · ` : '';
    return {
      kind: 'ms', cx: X(it.start) + Math.round(ppd / 2), cy: Math.round(rowH / 2), size, itemId: it.id,
      label: `${name}${formatShort(it.start)}${it.tentative ? '?' : ''}`,
      tip: `${itemTitle(doc, it)} · ${whenText(it)}${flagText(it) ? ` · ${flagText(it)}` : ''}`,
      colors: colorsOf(it), tentative: it.tentative, fixed: it.fixed, done: it.done, showLabel: !compact,
    };
  };
  const segsFor = (items: Item[], rowH: number, compact: boolean, detail = false): Seg[] => {
    const out: Seg[] = [];
    const groups = new Map<string, Item[]>();
    for (const it of items.filter(visible)) {
      if (isMs(it)) { out.push(msFor(it, rowH, compact, false)); continue; }
      const k = `${it.phase}:${it.start}:${it.end}`;
      groups.set(k, [...(groups.get(k) ?? []), it]);
    }
    const bars = [...groups.values()].map((g) => barFor(g, rowH, compact, detail));
    if (!compact) {
      for (const it of items.filter((i) => visible(i) && overdue.has(i.id) && !isMs(i))) {
        const x = X(it.end + 1);
        const w = Math.max(6, X(today + 1) - x);
        const h = rowH >= 36 ? 22 : 18;
        out.push({ kind: 'tail', x, w, top: Math.round((rowH - h) / 2), h, itemId: it.id, label: fitLabel(`${today - it.end}d late`, w), tip: `${itemTitle(doc, it)} was due ${formatShort(it.end)} and is still open` });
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
    return { kind: 'band', x, w, top, h, label: withLabel ? fitLabel(label, w) : '', tip: `${ini.title} · not committed · ${ini.maybe.text}` };
  };

  /** One bar for the whole extent of some items (coloured by health), plus their launch markers. */
  const span = (items: Item[], rowH: number, title: string, namedMilestones: boolean, pickId?: string): Seg[] => {
    const out: Seg[] = [];
    const bars = items.filter((it) => visible(it) && !isMs(it));
    const all = items.filter(visible);
    if (all.length) {
      const s0 = Math.min(...all.map((b) => b.start));
      const e0 = Math.max(...(bars.length ? bars : all).map((b) => b.end));
      const st = statusOf(doc, items, issues, today);
      const ph = pickId ? 14 : Math.min(12, rowH - 20);
      out.push({ kind: 'pill', x: X(s0), w: Math.max(10, X(e0 + 1) - X(s0)), top: Math.round(rowH / 2 - ph / 2), h: ph, tone: st.tone, tip: `${title} · ${formatShort(s0)} – ${formatShort(e0)} · ${st.text}`, pickId });
    }
    const ms = items.filter((i) => visible(i) && isMs(i)).sort((a, b) => a.start - b.start).map((it) => msFor(it, rowH, !namedMilestones, namedMilestones));
    // Named launches: drop a label that would run into the next launch (the name stays in the tooltip).
    if (namedMilestones) {
      ms.forEach((m, k) => {
        const next = ms[k + 1];
        if (m.kind === 'ms' && next?.kind === 'ms' && m.cx + m.size + m.label.length * 6.2 + 14 > next.cx - next.size) m.showLabel = false;
      });
    }
    out.push(...ms);
    return out;
  };

  const company = !!view.company;
  const needsAttention = (ini: Initiative) => {
    const t = initiativeStatus(doc, ini, issues, today).tone;
    return t === 'risk' || t === 'watch';
  };
  const visions = view.onlyVision ? doc.visions.filter((v) => v.id === view.onlyVision) : doc.visions;
  for (const v0 of visions) {
    const kept = v0.initiatives.filter((ini) => !finished(ini) && (!view.attention || needsAttention(ini)));
    const v = { ...v0, initiatives: kept };
    if (kept.length === 0 && (view.attention || v0.initiatives.length > 0)) continue;
    const undecided = isUndecidedVision(v);
    const items = v.initiatives.flatMap((i) => i.items);
    const canToggle = view.zoom !== 'quarter';
    const expanded = canToggle && !view.collapsed[v.id];
    const h = ROW_H.vision;
    let segs: Seg[];
    if (view.zoom === 'quarter') {
      segs = span(items, h, `${v.title}`, true);
      if (undecided) for (const ini of v.initiatives) { const b = band(ini, h, 18, 8, false); if (b) segs.push(b); }
    } else if (undecided && !expanded) {
      segs = v.initiatives.map((ini) => band(ini, h, 18, 8, false)).filter((s): s is Seg => !!s);
    } else if (expanded || company) {
      // Expanded: the vision shows its own overall timeline; the details are on its children's rows.
      segs = span(items, h, v.title, false);
    } else {
      segs = segsFor(items, h, false);
    }
    rows.push({
      key: `v:${v.id}`, kind: 'vision', depth: 0, y, h, title: v.title, canToggle, expanded, undecided, visionId: v.id,
      status: undecided ? { tone: 'maybe', text: 'Ideas we have not committed to yet' } : statusOf(doc, items, issues, today), segs, line: v.line,
    });
    if (!expanded) for (const it of items) itemY.set(it.id, y + h / 2);
    y += h;
    if (!expanded) continue;
    for (const ini of v.initiatives) {
      const week = view.zoom === 'week';
      const ih = ini.maybe ? ROW_H.initiative : week ? ROW_H.task : ROW_H.initiative;
      let isegs: Seg[];
      if (ini.maybe) {
        const b = band(ini, ih, 7, 22, true);
        isegs = b ? [b] : [{ kind: 'note', x: (X(today) + 12), y: ih / 2 + 4, text: 'No date yet' }];
      } else if (company) {
        // Company view: months summarise each initiative; weeks show its phases.
        isegs = week ? segsFor(ini.items, ih, false) : span(ini.items, ih, ini.title, false, `#${ini.id}`);
      } else isegs = week ? span(ini.items, ih, ini.title, false) : segsFor(ini.items, ih, false);
      rows.push({
        key: `i:${ini.id}`, kind: 'initiative', depth: 1, y, h: ih, title: ini.title, canToggle: false, expanded: false, undecided: !!ini.maybe,
        visionId: v.id, initiativeId: ini.id, status: initiativeStatus(doc, ini, issues, today), segs: isegs, line: ini.line,
      });
      if (!week || company) for (const it of ini.items) itemY.set(it.id, y + ih / 2);
      y += ih;
      if (week && !ini.maybe && !company) {
        for (const it of ini.items.filter(visible)) {
          const th = ROW_H.task;
          rows.push({
            key: `t:${it.id}`, kind: 'task', depth: 2, y, h: th, title: it.label ?? phaseOf(it).name, canToggle: false, expanded: false, undecided: false,
            visionId: v.id, initiativeId: ini.id, itemId: it.id, phaseColor: colorsOf(it),
            segs: isMs(it) ? [msFor(it, th, false, false)] : segsFor([it], th, false, true), line: it.line,
          });
          itemY.set(it.id, y + th / 2);
          y += th;
        }
      }
    }
  }

  const width = X(end + 1);
  const height = y;
  const deps: Dep[] = [];
  const summarised = company && view.zoom === 'month';
  const seen = new Set<string>();
  if (view.zoom !== 'quarter') {
    for (const t of doc.items) {
      for (const sid of t.after) {
        const s = doc.itemById.get(sid);
        if (!s || !visible(s) || !visible(t)) continue;
        // Summarised initiatives only show links between initiatives.
        if (summarised && s.initiativeId === t.initiativeId) continue;
        const from = summarised ? `#${s.initiativeId}` : s.id;
        const to = summarised ? `#${t.initiativeId}` : t.id;
        if (seen.has(`${from}>${to}`)) continue;
        seen.add(`${from}>${to}`);
        const y1 = itemY.get(s.id);
        const y2 = itemY.get(t.id);
        if (y1 === undefined || y2 === undefined) continue;
        const x1 = isMs(s) ? X(s.start) + ppd / 2 + 8 : X(s.end + 1);
        const x2 = isMs(t) ? X(t.start) + ppd / 2 - 8 : X(t.start);
        const dx = Math.max(24, Math.abs(x2 - x1) / 2);
        deps.push({
          from, to,
          d: `M${x1} ${y1} C${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
          arrow: `M${x2 - 5} ${y2 - 4} L${x2} ${y2} L${x2 - 5} ${y2 + 4}`,
        });
      }
    }
  }

  const months = monthsBetween(start, end, ppd, view.zoom, today);
  const todayX = today >= start && today <= end ? X(today) + Math.round(ppd / 2) : null;
  return { zoom: view.zoom, rows, width, height, ppd, start, end, months, todayX, deps, itemY, doneLanes };
}

function monthsBetween(start: Day, end: Day, ppd: number, zoom: Zoom, today: Day): Layout['months'] {
  const X = (d: Day) => Math.round((d - start) * ppd);
  const months: Layout['months'] = [];
  for (let m = addMonths(start, 0); m <= end; m = addMonths(m, 1)) {
    const next = addMonths(m, 1);
    const { month0, year } = ymd(m);
    const label = zoom === 'quarter' ? MONTHS[month0]! : MONTHS_LONG[month0]!;
    months.push({ x: X(m), w: X(next) - X(m), label: month0 === 0 ? `${label} '${String(year).slice(2)}` : label, current: today >= m && today < next });
  }
  return months;
}

/**
 * Stretch a layout to fill the space it's shown in: whole months are added after the plan's end
 * until the timeline is at least `width` wide, and the chart is at least `height` tall so grid
 * lines run to the bottom. Rows and bars don't move.
 */
export function fillLayout(layout: Layout, width: number, height: number): Layout {
  const out = { ...layout, height: Math.max(layout.height, height) };
  if (width <= layout.width) return out;
  let end = layout.end;
  while (Math.round((end + 1 - layout.start) * layout.ppd) < width) end = addMonths(end + 1, 1) - 1;
  // The current month keeps its highlight; there's no "today" to work out again.
  const current = layout.months.find((m) => m.current);
  const months = monthsBetween(layout.start, end, layout.ppd, layout.zoom, Number.NaN)
    .map((m) => (current && m.x === current.x ? { ...m, current: true } : m));
  return { ...out, end, months, width: Math.round((end + 1 - layout.start) * layout.ppd) };
}
