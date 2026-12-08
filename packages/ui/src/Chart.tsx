import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Day, Doc, Issue, Item } from '@gantt/core';
import { type LaneMode, blockedItems, earliestAfter, isEvent, dependentsOf, formatLong, formatShort, initiativeStatus, itemTitle, phaseColors, todayDay, ymd } from '@gantt/core';
import { type Box, drawnDay, fillLayout, overview, phaseRows, msRight, pathPoints, placeCard, relatedTo, segBoxes, todayLabelLeft, upstreamOf, type Layout, type Row, type Spot } from './layout';
import { type DragState, DepLines, Grid, MarkDefs, RowMarks, depTone, slackText, FreezeLabels } from './Marks';
import { type Theme, themedColors, toneColor } from './theme';
import { Icon } from './icons';
import { Questions } from './Questions';

export interface ChartProps {
  doc: Doc;
  layout: Layout;
  theme: Theme;
  issues: Issue[];
  allDeps: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onToggle: (visionId: string) => void;
  /** Expand (false) or collapse (true) every group. */
  onToggleAll?: (collapse: boolean) => void;
  /** Click a release freeze's name on the chart: edit it (the line it's written on). */
  onFreeze?: (line: number) => void;
  /** Rendered inside the popover for the selected item, or "#<initiative id>" (comment box, actions). */
  renderPopoverActions?: (id: string) => ReactNode;
  /** The phase card's Edit tab (name, dates, who, links). Without it the card has no tabs. */
  renderPhaseEdit?: (id: string) => ReactNode;
  /** "Find options" on a problem in the phase card. */
  onIssueOptions?: (issue: Issue) => void;
  /** Shows an "open" button on vision rows (company view: open the team's plan). */
  onOpenGroup?: (visionId: string) => void;
  openGroupLabel?: string;
  /** Company view: which plan an initiative comes from (shown as a tag on its name), and opening that plan. */
  teamOf?: (initiativeId: string) => { name: string; open: () => void } | null;
  /** Whether a group's "open" button applies (a goal shared by several plans has no single plan to open). */
  canOpenGroup?: (visionId: string) => boolean;
  readOnly?: boolean;
  /** Lets the person choose how an initiative's phases are laid out (null = the plan's default). */
  onLanes?: (initiativeId: string, mode: LaneMode | null) => void;
  /** Start scrolled so today is in view (default). Slides start at the beginning. */
  scrollToToday?: boolean;
  /** Show a card on the chart for the selected item (default). The plan view shows details in a side panel instead. */
  cards?: boolean;
  /** With cards off: still show the selected phase's card (details and actions) next to it. */
  phaseCard?: boolean;
  /** Clicking an initiative's or a vision's name. */
  onSelectInitiative?: (id: string) => void;
  onSelectVision?: (id: string) => void;
  /** "Add initiative" (with the vision's id) and "Add a goal" (null) rows. */
  onAddRow?: (visionId: string | null) => void;
  /** Dragging a goal's name: put it before another goal, or last (null). Undecided stays at the bottom. */
  onMoveVision?: (visionId: string, beforeId: string | null) => void;
  /** Dragging an initiative's name: into a goal, before one of its initiatives or last (null). */
  onMoveInitiative?: (initiativeId: string, visionId: string, beforeId: string | null) => void;
  /** Dragging a bar or launch: how many days its start and end moved. */
  /** `place`: onto a line of an initiative (Months), or before one of its phases / last (Weeks). */
  /** `join`: dropped so it meets a neighbour on its line, so `to` now waits on `from`. */
  onMove?: (id: string, startDelta: number, endDelta: number, place?: { initiativeId: string; lane?: number; before?: string | null }, join?: { from: string; to: string }) => void;
  /** Dragging the seam between two joined phases where `to` waits on `from`: `from` ends, and `to` starts, `days` later. */
  onMoveSeam?: (from: string, to: string, days: number) => void;
  /** Double-clicking a goal's or an initiative's name renames it in place. */
  onRename?: (kind: 'vision' | 'initiative', id: string, title: string) => void;
  /** Double-clicking a bar or a launch: a name of its own, or null to go back to the phase's name. */
  onRenamePhase?: (id: string, label: string | null) => void;
  /** Dragging a phase's name (Weeks view): into an initiative, before one of its phases or last (null). */
  onMovePhase?: (id: string, initiativeId: string, beforeId: string | null) => void;
  /** Dragging from a phase's link handle onto another: `to` waits on `from`. */
  onLink?: (from: string, to: string) => void;
  /** The × on a hovered link: `to` stops waiting on `from`. */
  onUnlink?: (from: string, to: string) => void;
  /** Double-clicking an empty part of an initiative's row: add its next phase there. */
  onAddAt?: (initiativeId: string, day: Day, phaseId: string, lane?: number) => void;
  /** Adding, answering or removing a question on a phase's card: the plan's new text, what changed, and the phase's id after. Without it questions are read-only. */
  onQuestions?: (text: string, message: string, id: string) => void;
  /** Phases and launches picked with Cmd/Ctrl+click, and changing that selection. */
  multi?: string[];
  onMulti?: (ids: string[]) => void;
  /** Export only the picked phases and launches. */
  onExportSelection?: () => void;
  /** A proposed version of the plan: what would move is outlined. */
  ghost?: Doc | null;
  /** An earlier version to compare with: where things were is drawn as a line under each bar. */
  baseline?: Doc | null;
}

/**
 * The phase a double-click adds: always a bar, never a launch. It's the bar phase after the latest one that ends
 * before the clicked day (the same one again at the end of the process), or the first bar phase.
 */
export function nextPhase(doc: Doc, initiativeId: string, day?: Day): { id: string; name: string; milestone: boolean } | null {
  const bars = doc.phases.filter((p) => !p.anywhere && p.style !== 'milestone');
  if (!bars.length) return null;
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  const before = (ini?.items ?? []).filter((it) => day === undefined || it.start < day);
  const used = before.map((it) => bars.findIndex((p) => p.id === it.phase)).filter((n) => n >= 0);
  const ph = bars[used.length ? Math.min(bars.length - 1, Math.max(...used) + 1) : 0]!;
  return { id: ph.id, name: ph.name, milestone: false };
}

const HEADER_H = 36;

/** An initiative's row as a drop target: where it is, and how many lines it has. */
export interface LaneRow { id: string; title: string; y: number; h: number; count: number }

/**
 * Where a bar being dragged up or down would land: which initiative, and which of its lines (`count` is a new line
 * below the others). Null means it stays where it is.
 *
 * It follows the bar, not the pointer: `grabY` is where the pointer went down and `barY` the bar's centre then, so
 * wherever on the bar it was grabbed, the bar's centre is `y - grabY + barY`. The bar keeps its own line while its
 * centre is within half a line of it, so a sideways drag (with the hand drifting a few pixels) never changes the
 * line. Its own row reaches half a line further down, so there is room to drop it on a new line under the others.
 * `firstLine` is how far below a row's top its first line's centre is; lines are `laneH` apart.
 */
export function dropLane(o: { y: number; grabY: number; barY: number; home: { id: string; lane: number }; rows: LaneRow[]; firstLine: number; laneH: number }): { row: LaneRow; lane: number } | null {
  const centre = o.y - o.grabY + o.barY;
  const home = o.rows.find((r) => r.id === o.home.id);
  if (home && centre >= home.y && centre < home.y + home.h + o.laneH / 2) {
    const lane = Math.max(0, Math.min(home.count, Math.round((centre - home.y - o.firstLine) / o.laneH)));
    return lane === o.home.lane ? null : { row: home, lane };
  }
  const row = o.rows.find((r) => r.id !== o.home.id && centre >= r.y && centre < r.y + r.h);
  if (!row) return null;
  // Another initiative: its height is split evenly between its lines and a new one at the bottom.
  return { row, lane: Math.max(0, Math.min(row.count, Math.floor((centre - row.y) / (row.h / (row.count + 1))))) };
}

export function Chart(props: ChartProps) {
  const { doc, theme, selected } = props;
  const [anchor, setAnchor] = useState<{ x: number; y: number; top: number } | null>(null);
  const [peek, setPeek] = useState<{ x: number; y: number; top: number; date: string; launches: Spot[]; bars: Spot[]; status?: Row['status'] } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const cards = props.cards !== false;
  const [drag, setDrag] = useState<(DragState & { x: number; y: number; label: string }) | null>(null);
  const dragRef = useRef<{ id: string; mode: 'move' | 'resize' | 'resize-start'; x0: number; moved: boolean; days: number } | null>(null);
  const suppressClick = useRef(false);

  // Fill the visible area: more months to the right, grid lines to the bottom.
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const labels = useRef<HTMLDivElement>(null);
  /** The phase under the pointer: its links show (nothing fades). Kept a moment after leaving, to reach its handle or a line. */
  const [hover, setHover] = useState<string | null>(null);
  /** The phase card's open tab; back to Overview whenever another phase is picked. */
  const [cardTab, setCardTab] = useState<'overview' | 'edit'>('overview');
  useEffect(() => setCardTab('overview'), [selected]);
  const [hoverDep, setHoverDep] = useState<string | null>(null);
  /** The phase card's search for a phase to link: what this one depends on (after), or what needs it (before). */
  const [adding, setAdding] = useState<'after' | 'before' | null>(null);
  useEffect(() => setAdding(null), [selected]);
  /** Picking on the chart what the selected phase depends on (after) or what needs it (before): a click links it. */
  const [picking, setPicking] = useState<'after' | 'before' | null>(null);
  useEffect(() => setPicking(null), [selected]);
  useEffect(() => {
    if (!picking) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); setPicking(null); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [picking]);
  /** The bar under the pointer: its whole name and dates. */
  const [barTip, setBarTip] = useState<{ text: string; when?: string; x: number; y: number; w: number } | null>(null);
  /** The name under the pointer in the left column: its swimlane is shaded across the chart. */
  const [laneHover, setLaneHover] = useState<string | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keep = () => { if (leaveTimer.current) { clearTimeout(leaveTimer.current); leaveTimer.current = null; } };
  /** Only work shown in detail (an open initiative's row, or its own row in Weeks) shows links and its link handle on hover. */
  const detailed = (id: string) => {
    const it = doc.itemById.get(id);
    return !!it && layout.rows.some((r) => (r.kind === 'initiative' || r.kind === 'task') && r.initiativeId === it.initiativeId && !r.undecided);
  };
  // While something is selected (clicked), only it reacts to the pointer: other timelines and launches stay still.
  /** Where the pointer is on the chart (for keeping a phase's handles while you reach for them). */
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const enter = (id: string) => {
    if (busyRef.current || !detailed(id) || (selected && selected !== id)) return;
    // Reaching for the hovered phase's handle over something else (the next launch, a label): keep the handles.
    if (hover && hover !== id && pointer.current && props.onLink) {
      const p = pointer.current;
      const near = (a: { x: number; y: number } | null) => !!a && Math.hypot(p.x - a.x, p.y - a.y) < 22;
      if (near(knobOf(hover, 'out')) || near(knobOf(hover, 'in'))) { keep(); return; }
    }
    keep(); setHover(id);
  };
  const leave = () => { keep(); leaveTimer.current = setTimeout(() => { setHover(null); setHoverDep(null); }, 300); };
  useEffect(() => { setHover(null); setHoverDep(null); setBarTip(null); }, [doc]);
  // Selecting something clears hover left on anything else.
  useEffect(() => { setHoverDep(null); if (selected) { setHover((h) => (h === selected ? h : null)); setBarTip(null); } }, [selected]);
  /** A link being drawn from a phase's handle. `out` (from its end): what you drop on waits on it. `in` (from its start): it waits on what you drop on. */
  const [link, setLink] = useState<{ from: string; dir: 'out' | 'in'; x1: number; y1: number; x2: number; y2: number; to: string | null } | null>(null);
  const [reorder, setReorder] = useState<{ key: string; at: number; left: number; onto?: { y: number; h: number } } | null>(null);
  /** While anything is being dragged, nothing else reacts to the pointer: no hover, tooltips, handles or lines. */
  const busy = !!(reorder || link || drag);
  const busyRef = useRef(false);
  busyRef.current = busy;
  useEffect(() => { if (busy) { setPeek(null); setBarTip(null); setLaneHover(null); if (!link && !drag) setHover(null); setHoverDep(null); } }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const [adder, setAdder] = useState<{ iniId: string; day: Day; x: number; y: number; lane: number; lanes: number } | null>(null);
  /** A phase being renamed in place: the box sits over its bar (or just after its diamond). */
  const [renaming, setRenaming] = useState<{ id: string; x: number; y: number; w: number; value: string; placeholder: string } | null>(null);
  const startRename = (id: string) => {
    const it = doc.itemById.get(id);
    const y = layout.itemY.get(id);
    if (!it || y === undefined) return;
    const X = (d: Day) => Math.round((d - layout.start) * layout.ppd);
    const ms = isEvent(doc, it);
    const x = ms ? X(drawnDay(doc, it)) + 10 : X(it.start);
    const w = ms ? 220 : Math.max(180, X(it.end + 1) - X(it.start));
    const ph = doc.phaseById.get(it.phase);
    setRenaming({ id, x, y, w, value: it.label ?? '', placeholder: ph?.name ?? '' });
  };
  const nameClick = useRef(false);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight - HEADER_H - 8 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const layout = useMemo(() => fillLayout(props.layout, room.w, room.h), [props.layout, room.w, room.h]);

  // Open on the present: a little of the recent past, then what's ahead. The rest of the past is a scroll away.
  useEffect(() => {
    const el = scroller.current;
    if (!el || layout.todayX === null || props.scrollToToday === false) return;
    const pastDays = { day: 3, week: 21, month: 45, quarter: 120, year: 365 }[layout.zoom];
    el.scrollLeft = Math.max(0, layout.todayX - Math.min(el.clientWidth * 0.25, pastDays * layout.ppd));
  }, [layout.ppd]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!selected) setAnchor(null); }, [selected]);
  // Esc lets go of a selection of several.
  useEffect(() => {
    if (!props.multi?.length) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') props.onMulti?.([]); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [props.multi?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Selected from elsewhere (a side panel, plan health): bring it into view.
  useEffect(() => {
    const el = scroller.current;
    if (cards || !el || !selected || selected.startsWith('#')) return;
    const it = doc.itemById.get(selected);
    const y = layout.itemY.get(selected);
    if (!it || y === undefined) return;
    const x = (it.start - layout.start) * layout.ppd;
    const labels = el.querySelector('.chart-labels')?.clientWidth ?? 0;
    const view = el.clientWidth - labels;
    // Leave room on the right for the phase's card (288px wide).
    if (x < el.scrollLeft || x > el.scrollLeft + view - 320) el.scrollTo({ left: Math.max(0, x - view * 0.3), behavior: 'smooth' });
    if (y + HEADER_H < el.scrollTop + 40 || y + HEADER_H > el.scrollTop + el.clientHeight - 140) el.scrollTo({ top: Math.max(0, y - 160), behavior: 'smooth' });
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Drag a bar sideways to change its dates (only its own: nothing else moves), or its right end to make it longer.
   * Drag it up or down to put it on another line, or into another initiative. Agreed dates keep their dates.
   */
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!props.onMove || e.button !== 0) return;
    const el = (e.target as Element).closest('[data-drag]');
    if (!el) return;
    const id = el.getAttribute('data-drag')!;
    const it = doc.itemById.get(id);
    if (!it) return;
    // A drag must not start selecting the page's text (clicks and double-clicks still come through).
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    const svg = e.currentTarget;
    const edge = (e.target as Element).getAttribute('data-resize');
    const mode = edge === 'start' ? 'resize-start' : edge !== null ? 'resize' : 'move';
    const scroll0 = scroller.current?.scrollLeft ?? 0;
    const vertical = mode === 'move' && layout.zoom === 'month';
    const y0 = layout.itemY.get(id);
    const home = layout.rows.find((r) => r.kind === 'initiative' && r.initiativeId === it.initiativeId);
    const homeLane = home && y0 !== undefined ? Math.round((y0 - home.y - layout.rowH.initiative / 2) / layout.laneH) : 0;
    const grabY = e.clientY - svg.getBoundingClientRect().top;
    const laneRows: LaneRow[] = layout.rows.filter((r) => r.kind === 'initiative' && !r.undecided && r.initiativeId)
      .map((r) => ({ id: r.initiativeId!, title: r.title, y: r.y, h: r.h, count: r.lanes?.count ?? 1 }));
    dragRef.current = { id, mode, x0: e.clientX, moved: false, days: 0 };
    /** Which initiative and line the dragged bar is over (see dropLane). */
    const placeAt = (clientY: number) => {
      if (!vertical || y0 === undefined) return null;
      const y = clientY - svg.getBoundingClientRect().top;
      const hit = dropLane({ y, grabY, barY: y0, home: { id: it.initiativeId, lane: homeLane }, rows: laneRows, firstLine: layout.rowH.initiative / 2, laneH: layout.laneH });
      if (!hit) return null;
      return { initiativeId: hit.row.id, lane: hit.lane, dy: hit.row.y + layout.rowH.initiative / 2 + hit.lane * layout.laneH - y0, title: hit.row.title };
    };
    // Weeks: every phase has its own row, so dragging up or down changes the order (or the initiative).
    const order = mode === 'move' && phaseRows(layout.zoom) && props.onMovePhase ? phaseSlots(id) : [];
    const ownRow = layout.rows.find((r) => r.kind === 'task' && r.itemId === id);
    let slot: (typeof order)[number] | null = null;
    const slotAt = (clientY: number) => {
      if (!order.length || !ownRow) return null;
      const y = clientY - svg.getBoundingClientRect().top;
      const best = order.reduce((b, p) => (Math.abs(p.at - y) < Math.abs(b.at - y) ? p : b));
      return best.before === '\u0000' ? null : best;
    };
    let place: ReturnType<typeof placeAt> = null;
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      // Near the chart's left or right edge, it scrolls, so a long bar's far end can be reached.
      const sc = scroller.current;
      const box = sc?.getBoundingClientRect();
      const labelsW = labels.current?.getBoundingClientRect().width ?? 0;
      if (sc && box && d.moved) {
        if (ev.clientX > box.right - 40) sc.scrollLeft += 16;
        else if (ev.clientX < box.left + labelsW + 40) sc.scrollLeft -= 16;
      }
      const dx = ev.clientX - d.x0 + ((sc?.scrollLeft ?? 0) - scroll0);
      if (!d.moved && Math.abs(dx) < 4 && Math.abs(ev.clientY - e.clientY) < 6) return;
      d.moved = true;
      place = placeAt(ev.clientY);
      slot = slotAt(ev.clientY);
      const nameOf = (x: string) => { const y = doc.itemById.get(x); return y ? (y.label ?? doc.phaseById.get(y.phase)?.name ?? x) : x; };
      const where = place ? `${place.initiativeId === it.initiativeId ? '' : `${place.title} · `}line ${place.lane + 1}`
        : slot ? `${slot.initiativeId === it.initiativeId ? '' : `${slot.title} · `}${slot.before ? `before ${nameOf(slot.before)}` : 'last'}` : '';
      if (it.fixed && mode === 'move') {
        d.days = 0;
        setDrag({ id, mode, dx: 0, dy: place?.dy ?? (slot && ownRow ? slot.at - ownRow.y - (slot.at > ownRow.y ? ownRow.h / 2 : 0) : 0), x: ev.clientX, y: ev.clientY, label: where || 'Agreed date: it keeps its dates. Turn off “Agreed” to change them.' });
        return;
      }
      const days = mode === 'resize' ? Math.max(it.start - it.end, Math.round(dx / layout.ppd))
        : mode === 'resize-start' ? Math.min(it.end - it.start, Math.round(dx / layout.ppd)) : Math.round(dx / layout.ppd);
      d.days = days;
      const s0 = mode === 'resize' ? it.start : it.start + days;
      const e0 = mode === 'resize-start' ? it.end : it.end + days;
      const when = isEvent(doc, it) ? formatShort(s0) : `${formatShort(s0)} – ${formatShort(e0)} · ${Math.round((e0 - s0 + 1) / 7 * 10) / 10} weeks`;
      setDrag({ id, mode, dx: days * layout.ppd, dy: place?.dy ?? (slot && ownRow ? slot.at - ownRow.y - (slot.at > ownRow.y ? ownRow.h / 2 : 0) : 0), x: ev.clientX, y: ev.clientY, label: where ? `${when} · ${where}` : when });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d?.moved) return;
      // The click that ends a drag doesn't also select.
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 0);
      const days = it.fixed && d.mode === 'move' ? 0 : d.days;
      const to = place ? { initiativeId: place.initiativeId, lane: place.lane + 1 } : slot ? { initiativeId: slot.initiativeId, before: slot.before } : undefined;
      const ds = d.mode === 'resize' ? 0 : days, de = d.mode === 'resize-start' ? 0 : days;
      const stays = !to || (!!place && place.initiativeId === it.initiativeId && place.lane === homeLane);
      const join = days && stays ? meets(id, it.start + ds, it.end + de) : undefined;
      if (days || to) props.onMove!(id, ds, de, to, join);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /**
   * A phase dropped so it meets a neighbour on its line (one ends the day before the other starts): the two are joined,
   * the later waiting on the earlier, unless they are linked already (either way round).
   */
  const meets = (id: string, start: Day, end: Day): { from: string; to: string } | undefined => {
    const it = doc.itemById.get(id);
    if (!it || isEvent(doc, it)) return undefined;
    const row = layout.rows.find((r) => r.segs.some((g) => g.kind === 'bar' && !g.compact && g.itemIds.includes(id)));
    const mine = row?.segs.find((g): g is Extract<typeof g, { kind: 'bar' }> => g.kind === 'bar' && g.itemIds.includes(id));
    if (!row || !mine) return undefined;
    for (const g of row.segs) {
      if (g.kind !== 'bar' || g.compact || g.top !== mine.top || g.itemIds.length !== 1 || g.itemIds[0] === id) continue;
      const n = doc.itemById.get(g.itemIds[0]!);
      if (!n || isEvent(doc, n) || n.initiativeId !== it.initiativeId || n.after.includes(id) || it.after.includes(n.id)) continue;
      if (n.start === end + 1) return { from: id, to: n.id };
      if (n.end + 1 === start) return { from: n.id, to: id };
    }
    return undefined;
  };

  /** Seams between joined phases where the later waits on the earlier: drag one to move where one ends and the next starts. */
  const seams = useMemo(() => {
    const out: Array<{ key: string; from: string; to: string; x: number; y: number; h: number }> = [];
    for (const d of layout.deps) {
      if (!d.touching) continue;
      for (const r of layout.rows) {
        const bar = (id: string) => r.segs.find((g): g is Extract<typeof g, { kind: 'bar' }> => g.kind === 'bar' && !g.compact && g.itemIds.length === 1 && g.itemIds[0] === id);
        const a = bar(d.from), b = bar(d.to);
        if (!a || !b || a.top !== b.top || Math.abs(a.x + a.w - b.x) > 1) continue;
        out.push({ key: `${d.from}>${d.to}`, from: d.from, to: d.to, x: b.x, y: r.y + b.top, h: b.h });
        break;
      }
    }
    return out;
  }, [layout]);

  const startSeam = (seam: (typeof seams)[number], e: React.PointerEvent) => {
    if (!props.onMoveSeam || e.button !== 0) return;
    const a = doc.itemById.get(seam.from), b = doc.itemById.get(seam.to);
    if (!a || !b) return;
    e.preventDefault();
    e.stopPropagation();
    setHoverDep(null);
    const sc = scroller.current;
    const scroll0 = sc?.scrollLeft ?? 0;
    const x0 = e.clientX;
    let days = 0, moved = false;
    const agreed = a.fixed || b.fixed;
    const move = (ev: PointerEvent) => {
      const box = sc?.getBoundingClientRect();
      const labelsW = labels.current?.getBoundingClientRect().width ?? 0;
      if (sc && box && moved) {
        if (ev.clientX > box.right - 40) sc.scrollLeft += 16;
        else if (ev.clientX < box.left + labelsW + 40) sc.scrollLeft -= 16;
      }
      const dx = ev.clientX - x0 + ((sc?.scrollLeft ?? 0) - scroll0);
      if (!moved && Math.abs(dx) < 4) return;
      moved = true;
      days = agreed ? 0 : Math.max(a.start - a.end, Math.min(b.end - b.start, Math.round(dx / layout.ppd)));
      const label = agreed ? 'Agreed date: it keeps its dates. Turn off “Agreed” to change them.'
        : `${itemTitle(doc, a)} ends ${formatShort(a.end + days)} · ${itemTitle(doc, b)} starts ${formatShort(b.start + days)}`;
      setDrag({ id: a.id, mode: 'resize', dx: days * layout.ppd, seam: b.id, x: ev.clientX, y: ev.clientY, label });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (!moved) return;
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 0);
      if (days) props.onMoveSeam!(a.id, b.id, days);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // Only a click highlights: the selected phase's chain, or a selected initiative and what it waits on. Hovering changes nothing.
  const focusId = selected;
  const related = useMemo(() => {
    if (!focusId) return null;
    // A goal picked by name fades nothing. An initiative keeps its own work bright, and everything that work waits on.
    if (!cards && focusId.startsWith('@')) return null;
    if (!cards && focusId.startsWith('#')) {
      const ini = doc.initiatives.find((i) => i.id === focusId.slice(1));
      return ini?.items.length ? upstreamOf(layout, ini.items.map((i) => i.id)) : null;
    }
    return relatedTo(layout, focusId);
  }, [focusId, layout, cards, doc]);
  const linkTo = link?.to ?? null;
  /** While drawing a link, the phase under the pointer stays bright even if the selection faded it. */
  const shownRelated = useMemo(() => (related && linkTo ? new Set([...related, linkTo]) : related), [related, linkTo]);
  const handlers = {
    selected,
    multi: props.multi?.length ? new Set(props.multi) : null,
    related: shownRelated,
    draggable: !!props.onMove,
    onEnter: enter,
    onLeave: leave,
    onTip: (t: { text: string; when?: string; x: number; y: number; w: number } | null) => setBarTip(t && !busyRef.current && !selected ? t : null),
    onPick: (id: string, a: { x: number; y: number; top: number }, additive?: boolean) => {
      if (suppressClick.current) return;
      // Cmd/Ctrl+click: add it to (or take it out of) a selection of several, starting from what was selected.
      if (additive && props.onMulti) {
        const cur = new Set(props.multi ?? []);
        if (!cur.size && selected && doc.itemById.has(selected)) cur.add(selected);
        if (cur.has(id)) cur.delete(id); else cur.add(id);
        if (selected) props.onSelect(null);
        props.onMulti([...cur]);
        return;
      }
      if (picking && selected && props.onLink) {
        if (id !== selected) { if (picking === 'after') props.onLink(id, selected); else props.onLink(selected, id); }
        return;
      }
      if (props.multi?.length) props.onMulti?.([]);
      if (selected === id) { props.onSelect(null); return; }
      setAnchor(a);
      props.onSelect(id);
    },
  };

  const item = selected ? doc.itemById.get(selected) : undefined;
  /** Where the selected phase's card goes: under the bar (worked out from the chart, so it follows edits and keyboard picks). */
  const cardAt = useMemo(() => {
    if (cards) return anchor;
    if (!props.phaseCard || !item || drag || renaming) return null;
    const y = layout.itemY.get(item.id);
    if (y === undefined) return null;
    const x = Math.round((Math.max(item.start, layout.start) - layout.start) * layout.ppd);
    return { x, y: y + 11, top: y - 11 };
  }, [cards, anchor, props.phaseCard, item, layout, drag, renaming]);
  const popover = useMemo(() => {
    if (!item || !cardAt) return null;
    const ph = doc.phaseById.get(item.phase)!;
    const c = themedColors(phaseColors(ph.color), theme);
    const facts: Array<{ k: string; v: string; tone?: 'risk' | 'watch'; issue?: Issue }> = [];
    const held = blockedItems(doc).get(item.id);
    if (held?.direct) facts.push({ k: 'Blocked', v: held.initiative.blocked!.reason || 'No reason given', tone: 'risk' });
    else if (held) facts.push({ k: 'Held up by', v: `${held.initiative.title}, blocked${held.initiative.blocked!.reason ? `: ${held.initiative.blocked!.reason}` : ''}`, tone: 'risk' });
    // Every problem with this phase, worst first.
    const mine = props.issues.filter((i) => i.itemId === item.id && (i.severity === 'error' || i.severity === 'warning') && !(held && i.kind === 'blocked'))
      .sort((a, b) => (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1));
    for (const issue of mine) facts.push({ k: 'Problem', v: issue.title, tone: issue.severity === 'error' ? 'risk' : 'watch', issue });
    if (item.by) facts.push({ k: doc.phaseById.get(item.phase)?.anywhere ? 'Waiting on' : 'Done by', v: item.by });
    if (item.after.length) facts.push({ k: 'After', v: item.after.map((a) => (doc.itemById.get(a) ? itemTitle(doc, doc.itemById.get(a)!) : a)).join(', ') });
    const deps = dependentsOf(doc, item.id);
    if (deps.length) facts.push({ k: 'Unblocks', v: deps.map((d) => itemTitle(doc, d)).join(', ') });
    const ms = isEvent(doc, item);
    const when = ms ? formatShort(item.start) : `${formatShort(item.start)} – ${item.softEnd ? '~' : ''}${formatShort(item.end)}`;
    const weeks = Math.round((item.end - item.start + 1) / 7);
    /** A linked phase, and the days to spare between the two (below 0: the later one starts too early). */
    const link = (x: Item, slack: number, side: 'ends' | 'starts') => {
      const xc = themedColors(phaseColors(doc.phaseById.get(x.phase)?.color ?? 'gray'), theme);
      const ev = isEvent(doc, x);
      // Only the date that matters for the link: when what comes first ends, or when what waits starts.
      return { id: x.id, title: itemTitle(doc, x), done: x.done, ev, color: ev ? xc.border : xc.fill, border: xc.border, slack,
        when: ev ? formatShort(x.start) : `${side} ${formatShort(side === 'ends' ? x.end : x.start)}` };
    };
    // Tightest first: what most needs watching is on top; done work goes last.
    const byNeed = (a: { slack: number; done: boolean }, b: { slack: number; done: boolean }) => Number(a.done) - Number(b.done) || a.slack - b.slack;
    const after = item.after.map((a) => doc.itemById.get(a)).filter((x): x is Item => !!x).map((x) => link(x, item.start - earliestAfter(doc, x, item), 'ends')).sort(byNeed);
    const before = deps.map((x) => link(x, x.start - earliestAfter(doc, item, x), 'starts')).sort(byNeed);
    return { item, ph, c, facts, weeks, after, before, when: ms ? `${when}${item.tentative ? '?' : ''}` : when };
  }, [item, cardAt, doc, props.issues]);

  const ini = selected?.startsWith('#') ? doc.initiatives.find((i) => i.id === selected.slice(1)) : undefined;
  const iniPop = useMemo(() => {
    if (!ini || !anchor) return null;
    const st = initiativeStatus(doc, ini, props.issues);
    const vision = doc.visions.find((v) => v.id === ini.visionId);
    const where = (id: string) => {
      const other = doc.itemById.get(id);
      const oi = other && doc.initiatives.find((i) => i.id === other.initiativeId);
      const ov = oi && doc.visions.find((v) => v.id === oi.visionId);
      return oi ? `${ov && ov.id !== ini.visionId ? `${ov.title}: ` : ''}${oi.title}` : id;
    };
    const facts: Array<{ k: string; v: string; tone?: 'risk' }> = [];
    if (st.tone === 'risk' || st.tone === 'watch') facts.push({ k: 'Problem', v: st.text, tone: st.tone === 'risk' ? 'risk' : undefined });
    const launches = ini.items.filter((it) => isEvent(doc, it));
    if (launches.length) facts.push({ k: 'Key dates', v: launches.map((l) => `${itemTitle(doc, l)} ${formatShort(l.start)}${l.tentative ? '?' : ''}`).join(', ') });
    const waits = [...new Set(ini.items.flatMap((it) => it.after).filter((a) => doc.itemById.get(a)?.initiativeId !== ini.id).map(where))];
    if (waits.length) facts.push({ k: 'Waits on', v: waits.join(', ') });
    const ids = new Set(ini.items.map((i) => i.id));
    const blocks = [...new Set(doc.items.filter((it) => it.initiativeId !== ini.id && it.after.some((a) => ids.has(a))).map((it) => where(it.id)))];
    if (blocks.length) facts.push({ k: 'Unblocks', v: blocks.join(', ') });
    const all = ini.items;
    const when = all.length ? `${formatShort(Math.min(...all.map((i) => i.start)))} – ${formatShort(Math.max(...all.map((i) => i.end)))}` : ini.maybe ? `Maybe ${ini.maybe.text}`.trim() : 'No dates yet';
    return { st, facts, when: vision ? `${vision.title} · ${when}` : when };
  }, [ini, anchor, doc, props.issues]);

  // Collapsed rows show one summary bar; hovering anywhere on it says what is happening there.
  /** Double-clicking an empty part of an initiative's row adds its next phase, starting that week. */
  /** Right-click or double-click anywhere in an initiative's row (also on a bar) to choose what to add there. */
  const onSvgDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    // Double-click on a bar or a launch renames it in place; right-click still offers to add something there.
    const onMark = e.type === 'dblclick' ? (e.target as Element).closest('[data-drag]')?.getAttribute('data-drag') : null;
    if (onMark && props.onRenamePhase) { startRename(onMark); return; }
    if (!props.onAddAt || overview(layout.zoom)) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const row = layout.rows.find((r) => (r.kind === 'initiative' || r.kind === 'task') && !r.undecided && r.initiativeId && y >= r.y && y < r.y + r.h);
    if (!row) return;
    e.preventDefault(); // a right-click shows this menu instead of the browser's
    const raw = layout.start + Math.floor(x / layout.ppd);
    const day = layout.zoom === 'month' ? raw - ((ymd(raw).weekday + 6) % 7) : raw;
    // The line of the swimlane that was clicked (1 = top), so what's added goes there.
    const lanes = row.kind === 'initiative' ? row.lanes?.count ?? 1 : 1;
    const lane = Math.min(lanes, Math.max(1, Math.floor((y - row.y) / (row.h / lanes)) + 1));
    setAdder({ iniId: row.initiativeId!, day, x: e.clientX, y: e.clientY, lane, lanes });
  };

  const onSvgMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    pointer.current = { x, y };
    if (busy) return;
    // The row under the pointer shades its swimlane, as hovering its name does.
    const under = layout.rows.find((r) => r.kind !== 'add' && y >= r.y && y < r.y + r.h);
    if ((under?.key ?? null) !== laneHover) setLaneHover(under?.key ?? null);
    const row = layout.rows.find((r) => r.spots && y >= r.y && y < r.y + r.h);
    if (!row?.spots) { if (peek) setPeek(null); return; }
    const launches = row.spots.filter((s) => s.launch && Math.abs(s.x - x) <= 9);
    const bars = launches.length ? [] : row.spots.filter((s) => !s.launch && x >= s.x && x < s.x + s.w);
    // Within the group's span (a summary pill, or the stacked bars), gaps say "nothing scheduled".
    const pill = row.segs.find((g) => g.kind === 'pill');
    const from = Math.min(...row.spots.map((s) => s.x));
    const to = Math.max(...row.spots.map((s) => s.x + s.w));
    const onPill = pill && pill.kind === 'pill' ? x >= pill.x && x < pill.x + pill.w : x >= from && x <= to;
    if (!launches.length && !bars.length && !onPill) { if (peek) setPeek(null); return; }
    const day = layout.start + Math.floor(x / layout.ppd);
    setPeek({ x, y: row.y + row.h, top: row.y, date: formatShort(day), launches, bars, status: row.status });
  };

  /** Selects a phase by id (from a link on a card): its card opens and the chart scrolls to it. */
  const selectItem = (id: string) => {
    for (const r of layout.rows) {
      for (const g of r.segs) {
        const hit = (g.kind === 'bar' && g.itemIds.includes(id)) || ((g.kind === 'ms' || g.kind === 'tail') && g.itemId === id);
        if (!hit) continue;
        const a = g.kind === 'ms' ? { x: g.cx - g.size / 2, y: r.y + g.cy + g.size / 2, top: r.y + g.cy - g.size / 2 } : { x: g.x, y: r.y + g.top + g.h, top: r.y + g.top };
        setAnchor(a);
        props.onSelect(id);
        const el = scroller.current;
        const labels = el?.querySelector('.chart-labels')?.clientWidth ?? 0;
        if (el && (a.x < el.scrollLeft || a.x > el.scrollLeft + el.clientWidth - labels - 320)) el.scrollTo({ left: Math.max(0, a.x - 120), behavior: 'smooth' });
        if (el && (a.top < el.scrollTop || a.y > el.scrollTop + el.clientHeight - 260)) el.scrollTo({ top: Math.max(0, a.top - 120), behavior: 'smooth' });
        return;
      }
    }
    props.onSelect(id);
  };

  type Slot = { at: number; left: number; onto?: { y: number; h: number }; drop: () => void };
  /** Press on a name and drag it to one of the slots; a press without moving stays a click. */
  const startReorder = (key: string, e: React.PointerEvent, slots: Slot[]) => {
    if (e.button !== 0 || !labels.current || !slots.length) return;
    const y0 = e.clientY;
    const pick = (clientY: number) => {
      const y = clientY - labels.current!.getBoundingClientRect().top - HEADER_H;
      return slots.reduce((best, s) => (Math.abs((s.onto ? s.onto.y + s.onto.h / 2 : s.at) - y) < Math.abs((best.onto ? best.onto.y + best.onto.h / 2 : best.at) - y) ? s : best));
    };
    let live = false;
    const move = (ev: PointerEvent) => {
      if (!live && Math.abs(ev.clientY - y0) < 5) return;
      live = true;
      const s = pick(ev.clientY);
      setReorder({ key, at: s.at, left: s.left, onto: s.onto });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setReorder(null);
      if (!live) return;
      nameClick.current = true;
      setTimeout(() => { nameClick.current = false; }, 0);
      pick(ev.clientY).drop();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Goals go before another goal or last; Undecided stays at the bottom. */
  const grabGoal = (row: Row, e: React.PointerEvent) => {
    const goals = layout.rows.filter((r) => r.kind === 'vision');
    const fixedLast = goals.find((r) => r.undecided);
    const end = fixedLast ? fixedLast.y : Math.max(...layout.rows.filter((r) => r.kind !== 'add').map((r) => r.y + r.h));
    const slots: Slot[] = goals.filter((r) => !r.undecided).map((r) => ({ at: r.y, left: 6, drop: () => props.onMoveVision!(row.visionId, r.visionId) }));
    slots.push({ at: end, left: 6, drop: () => props.onMoveVision!(row.visionId, null) });
    startReorder(row.key, e, slots);
  };

  /** Initiatives go before another initiative, at the end of an open goal, or onto a closed goal. */
  const grabInitiative = (row: Row, e: React.PointerEvent) => {
    const slots: Slot[] = [];
    const rows = layout.rows;
    rows.forEach((g, gi) => {
      if (g.kind !== 'vision' || g.undecided) return;
      const go = (before: string | null) => () => props.onMoveInitiative!(row.initiativeId!, g.visionId, before);
      if (!g.expanded) { slots.push({ at: g.y + g.h, left: 6, onto: { y: g.y, h: g.h }, drop: go(null) }); return; }
      let end = g.y + g.h;
      for (let k = gi + 1; k < rows.length && rows[k]!.kind !== 'vision' && rows[k]!.visionId === g.visionId; k++) {
        const r = rows[k]!;
        if (r.kind === 'initiative') slots.push({ at: r.y, left: indent(1) - 4, drop: go(r.initiativeId!) });
        if (r.kind === 'add') break;
        end = r.y + r.h;
      }
      slots.push({ at: end, left: indent(1) - 4, drop: go(null) });
    });
    startReorder(row.key, e, slots);
  };

  /** Phases (their own rows in Weeks) go before another phase, or last in an initiative. */
  /** Where a phase can go in Weeks: before any phase row, or last in any initiative. No-op places are left out. */
  const phaseSlots = (id: string) => {
    const out: Array<{ at: number; initiativeId: string; before: string | null; title: string }> = [];
    const rows = layout.rows;
    const it = doc.itemById.get(id);
    rows.forEach((g, gi) => {
      if (g.kind !== 'initiative' || g.undecided || !g.initiativeId) return;
      let end = g.y + g.h;
      const ids: string[] = [];
      for (let k = gi + 1; k < rows.length && rows[k]!.kind === 'task' && rows[k]!.initiativeId === g.initiativeId; k++) {
        const r = rows[k]!;
        out.push({ at: r.y, initiativeId: g.initiativeId, before: r.itemId!, title: g.title });
        ids.push(r.itemId!);
        end = r.y + r.h;
      }
      out.push({ at: end, initiativeId: g.initiativeId, before: null, title: g.title });
      // Right where it already is: before itself, before the next one, or last when it is last.
      if (it && it.initiativeId === g.initiativeId) {
        const k = ids.indexOf(id);
        const next = ids[k + 1] ?? null;
        for (let j = out.length - 1; j >= 0 && out[j]!.initiativeId === g.initiativeId; j--) {
          if (out[j]!.before === id || out[j]!.before === next) out[j] = { ...out[j]!, before: '\u0000' };
        }
      }
    });
    return out;
  };
  const grabPhase = (row: Row, e: React.PointerEvent) => {
    const slots: Slot[] = phaseSlots(row.itemId!).map((p) => ({
      at: p.at, left: indent(2) - 4, drop: () => { if (p.before !== '\u0000') props.onMovePhase!(row.itemId!, p.initiativeId, p.before); },
    }));
    startReorder(row.key, e, slots);
  };

  const grabFor = (r: Row) => {
    if (props.readOnly) return undefined;
    if (r.kind === 'task' && props.onMovePhase && r.itemId) return grabPhase;
    if (r.kind === 'vision' && props.onMoveVision && !r.undecided && r.line >= 0) return grabGoal;
    if (r.kind === 'initiative' && props.onMoveInitiative) return grabInitiative;
    return undefined;
  };

  const linkEditing = !!(props.onLink || props.onUnlink) && !overview(layout.zoom) && !props.readOnly;
  /** Where a phase ends on the chart: its link handle sits just after it (after a launch's date label, so it never covers it). */
  const endOf = (id: string) => {
    const it = doc.itemById.get(id);
    const y = layout.itemY.get(id);
    if (!it || y === undefined) return null;
    const X = (d: Day) => (d - layout.start) * layout.ppd;
    if (!isEvent(doc, it)) return { x: X(it.end + 1), y };
    // A launch: just below its diamond (its date label is to its right), where its lines leave from. The handle is
    // drawn 16px to the right of this point.
    const ms = layout.rows.flatMap((r) => r.segs).find((g): g is Extract<typeof g, { kind: 'ms' }> => g.kind === 'ms' && g.itemId === id);
    const cx = ms ? ms.cx : X(drawnDay(doc, it));
    const half = ms ? ms.size * 0.72 : 9;
    // With room before its label (it feeds other work), the handle sits in that gap, by its right corner.
    if (ms?.lead) return { x: ms.cx + ms.size / 2 + (7 * layout.scale + ms.lead) / 2 - 16, y };
    return { x: cx - 16, y: y + half + 7 };
  };
  /** Where a phase starts on the chart: its "depends on" handle sits just before it. */
  const startOf = (id: string) => {
    const it = doc.itemById.get(id);
    const y = layout.itemY.get(id);
    if (!it || y === undefined) return null;
    const X = (d: Day) => (d - layout.start) * layout.ppd;
    return { x: isEvent(doc, it) ? X(drawnDay(doc, it)) - 8 : X(it.start), y };
  };
  /**
   * Where a phase's link handle sits. On a bar: a port just outside each end, level with its middle (start: "Depends
   * on", end: "Required for"), so it never covers the bar's name. On a launch: beside it, as its lines leave from there.
   */
  const knobOf = (id: string, dir: 'out' | 'in') => {
    const it = doc.itemById.get(id);
    const p = dir === 'out' ? endOf(id) : startOf(id);
    if (!it || !p) return null;
    if (isEvent(doc, it)) return { x: dir === 'out' ? p.x + 16 : p.x - 16, y: p.y };
    // The bar's own middle (it may sit on a lane of its row, away from the row's middle).
    let cy = p.y;
    for (const r of layout.rows) for (const sg of r.segs) if (sg.kind === 'bar' && !sg.compact && sg.itemIds.includes(id)) cy = r.y + sg.top + sg.h / 2;
    const gap = 12 * layout.scale;
    return { x: dir === 'out' ? p.x + gap : p.x - gap, y: cy };
  };
  /** Press on a handle and drop on another phase. From the end handle that phase now waits on this one; from the start handle this one waits on it. */
  const startLink = (from: string, e: React.PointerEvent, dir: 'out' | 'in' = 'out') => {
    e.stopPropagation();
    e.preventDefault();
    const svg = (e.currentTarget as SVGElement).ownerSVGElement!;
    const p0 = knobOf(from, dir);
    if (!p0) return;
    const x1 = p0.x;
    const target = (ev: PointerEvent) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-drag]');
      const id = el?.getAttribute('data-drag') ?? null;
      return id && id !== from ? id : null;
    };
    const move = (ev: PointerEvent) => {
      const b = svg.getBoundingClientRect();
      setLink({ from, dir, x1, y1: p0.y, x2: ev.clientX - b.left, y2: ev.clientY - b.top, to: target(ev) });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setLink(null);
      const to = target(ev);
      if (to) { if (dir === 'out') props.onLink?.(from, to); else props.onLink?.(to, from); }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /**
   * The hovered phase's link handles, a line being drawn, and × buttons on the lines of the hovered or selected phase.
   * The lines' wide hit areas go `under` the bars and launches (where they overlap, the bar wins). The
   * handles go `over` everything, so a label or a launch next to them never makes them impossible to grab.
   */
  const LinkEditor = ({ layer }: { layer: 'under' | 'over' }) => {
    const owner = hover ?? selected;
    const lines = owner ? layout.deps.filter((d) => d.mid && (d.from === owner || d.to === owner) && !d.from.startsWith('#') && (!d.far || props.allDeps)) : [];
    const handleAt = hover && props.onLink && !link ? knobOf(hover, 'out') : null;
    const inAt = hover && props.onLink && !link ? knobOf(hover, 'in') : null;
    const toName = (id: string) => { const it = doc.itemById.get(id); return it ? itemTitle(doc, it) : id; };
    if (layer === 'under') return (
      <g>
        {props.onUnlink && lines.map((d) => {
          // A wide, invisible strip along the line: hovering it opens the line's card (see `depCard`).
          const key = `${d.from}>${d.to}`;
          return (
            <g key={key}>
              {hoverDep === key && <path d={d.d} fill="none" stroke={theme.text} strokeWidth="3" strokeLinecap="round" style={{ pointerEvents: 'none' }} />}
              <path d={d.d} fill="none" stroke="transparent" strokeWidth="12" style={{ cursor: 'pointer' }}
                onMouseEnter={() => { keep(); setHoverDep(key); }} onMouseLeave={leave} />
            </g>
          );
        })}
      </g>
    );
    /**
     * A handle, on top of everything so text or another launch never covers it: a small round port with an arrow, into
     * the phase at its start ("Depends on"), out of it at its end ("Required for"). Hovered, it fills in and its name
     * shows above it, clear of the bar and its neighbours.
     */
    const handle = (k: { x: number; y: number }, dir: 'out' | 'in', title: string) => {
      const s = layout.scale;
      const r = 9 * s;
      const label = dir === 'out' ? 'Required for' : 'Depends on';
      const w = Math.round(label.length * 6.2 + 16);
      // An arrow into a bar's start (in) or out of its end (out), with the bar's edge as a short upright.
      const u = 3.6 * s;
      const icon = dir === 'in'
        ? `M${k.x - u * 1.3} ${k.y}H${k.x + u * 0.6}M${k.x - u * 0.2} ${k.y - u * 0.8}L${k.x + u * 0.6} ${k.y}L${k.x - u * 0.2} ${k.y + u * 0.8}M${k.x + u * 1.4} ${k.y - u * 1.1}V${k.y + u * 1.1}`
        : `M${k.x - u * 1.4} ${k.y - u * 1.1}V${k.y + u * 1.1}M${k.x - u * 0.6} ${k.y}H${k.x + u * 1.3}M${k.x + u * 0.5} ${k.y - u * 0.8}L${k.x + u * 1.3} ${k.y}L${k.x + u * 0.5} ${k.y + u * 0.8}`;
      return (
        <g className={`link-handle ${dir}`} onMouseEnter={keep} onMouseLeave={leave} onPointerDown={(e) => startLink(hover!, e, dir)} style={{ cursor: 'crosshair' }}>
          <title>{title}</title>
          <circle cx={k.x} cy={k.y} r={r + 4} fill="transparent" />
          <circle className="lh-port" cx={k.x} cy={k.y} r={r} fill={theme.surface} stroke={theme.text} strokeWidth="1.5" />
          <path className="lh-icon" d={icon} fill="none" stroke={theme.text} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: 'none' }} />
          <g className="lh-tip" style={{ pointerEvents: 'none' }}>
            <rect x={k.x - w / 2} y={k.y - r - 26} width={w} height={20} rx={6} fill={theme.accent} />
            <text x={k.x} y={k.y - r - 12} textAnchor="middle" fontSize="11" fontWeight="600" fill={theme.accentText}>{label}</text>
          </g>
        </g>
      );
    };
    return (
      <g>
        {handleAt && handle(handleAt, 'out', 'Drag onto the phase that needs this one first')}
        {inAt && handle(inAt, 'in', 'Drag onto the phase this one needs first')}
        {link?.to && (() => {
          // The phase it will link to if you let go now: outlined, so it is clear which one it is.
          for (const r of layout.rows) for (const sg of r.segs) {
            if (sg.kind === 'bar' && !sg.compact && sg.itemIds.includes(link.to!)) {
              return <rect key="target" x={sg.x - 3} y={r.y + sg.top - 3} width={sg.w + 6} height={sg.h + 6} rx={7} fill="none" stroke={theme.accent} strokeWidth="2" style={{ pointerEvents: 'none' }} />;
            }
            if (sg.kind === 'ms' && sg.itemId === link.to) {
              const d = sg.size / 2 + 5;
              return <path key="target" d={`M${sg.cx} ${r.y + sg.cy - d}L${sg.cx + d} ${r.y + sg.cy}L${sg.cx} ${r.y + sg.cy + d}L${sg.cx - d} ${r.y + sg.cy}Z`} fill="none" stroke={theme.accent} strokeWidth="2" strokeLinejoin="round" style={{ pointerEvents: 'none' }} />;
            }
          }
          return null;
        })()}
        {link && (
          <g style={{ pointerEvents: 'none' }}>
            <path d={(() => { const k = (link.dir === 'out' ? 1 : -1) * Math.max(24, Math.abs(link.x2 - link.x1) / 2); return `M${link.x1} ${link.y1} C${link.x1 + k} ${link.y1}, ${link.x2 - k} ${link.y2}, ${link.x2} ${link.y2}`; })()}
              fill="none" stroke={theme.accent} strokeWidth="1.5" strokeDasharray={link.to ? undefined : '4 3'} />
            <circle cx={link.x2} cy={link.y2} r="3" fill={theme.accent} />
          </g>
        )}
      </g>
    );
  };

  /** A row's swimlane: the row and everything under it (an initiative's phase rows, a goal's initiatives). */
  const swimlane = (key: string) => {
    const i = layout.rows.findIndex((r) => r.key === key);
    const r = layout.rows[i];
    if (!r || r.kind === 'add') return null;
    let end = r.y + r.h;
    for (let k = i + 1; k < layout.rows.length; k++) {
      const n = layout.rows[k]!;
      if (n.depth <= r.depth || n.kind === 'add') break;
      end = n.y + n.h;
    }
    return { y: r.y, h: end - r.y };
  };
  const lane = laneHover && !busy ? swimlane(laneHover) : null;

  const popW = 320;
  const popX = anchor ? Math.max(8, Math.min(anchor.x, layout.width - popW - 8)) : 0;
  const popBelow = anchor ? anchor.y + 10 + 260 < props.layout.height + 120 : true;
  const popY = anchor ? (popBelow ? anchor.y + 10 : Math.max(0, anchor.y - 300)) : 0;

  /**
   * Where the open card sits: next to what it's about, placed so it covers as little as it can of the work linked to
   * it (and the lines between), then of other work. Worked out once the card is drawn and its size is known.
   */
  const cardEl = useRef<HTMLDivElement>(null);
  const [cardPos, setCardPos] = useState<{ x: number; y: number; for: string } | null>(null);
  /** What the card was last placed for: the selection, the zoom, and where the selection is drawn. */
  const placedFor = useRef('');
  useLayoutEffect(() => {
    const el = cardEl.current;
    const sc = scroller.current;
    if (!el || !sc || !selected) { placedFor.current = ''; return; }
    const boxes = segBoxes(layout);
    const mine = boxes.filter((b) => b.ids.includes(selected)).map((b) => b.box);
    const a = cardAt ?? anchor;
    const target: Box | null = mine.length
      ? (() => { const x = Math.min(...mine.map((b) => b.x)), y = Math.min(...mine.map((b) => b.y)); return { x, y, w: Math.max(...mine.map((b) => b.x + b.w)) - x, h: Math.max(...mine.map((b) => b.y + b.h)) - y }; })()
      : a ? { x: a.x, y: a.top, w: 24, h: Math.max(1, a.y - a.top) } : null;
    if (!target) return;
    // Placed again only when the selection, the zoom or where it's drawn changes: not while you type in the card.
    const key = `${selected}|${layout.zoom}|${layout.scale}|${Math.round(target.x)}|${Math.round(target.y)}`;
    if (placedFor.current === key) return;
    placedFor.current = key;
    const near = related ?? new Set<string>();
    const avoid: Array<Box & { weight: number }> = boxes.filter((b) => !b.ids.includes(selected)).map((b) => ({ ...b.box, weight: b.ids.some((id) => near.has(id)) ? 8 : 1 }));
    for (const d of layout.deps) {
      if (!d.d || !(near.has(d.from) && near.has(d.to))) continue;
      for (const p of pathPoints(d.d)) avoid.push({ x: p.x - 6, y: p.y - 6, w: 12, h: 12, weight: 6 });
    }
    const labelsW = sc.querySelector('.chart-labels')?.clientWidth ?? 0;
    const view = { x: sc.scrollLeft, y: sc.scrollTop, w: sc.clientWidth - labelsW, h: sc.clientHeight - HEADER_H };
    // Room for it to grow a little (an answer box, a new question) without covering what it was kept off.
    const p = placeCard(target, { w: el.offsetWidth, h: el.offsetHeight + 40 }, avoid, view, { w: layout.width, h: layout.height });
    setCardPos({ ...p, for: selected });
  });
  /**
   * The hover card sits under its row, but flips above it (or slides up) when that would run past the bottom of what's
   * visible, and stays within the visible width: on a short chart, like a presentation slide, it would be cut off.
   */
  const peekEl = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = peekEl.current;
    const sc = scroller.current;
    if (!el || !sc || !peek) return;
    const labelsW = sc.querySelector<HTMLElement>('.chart-labels')?.offsetWidth ?? 0;
    const w = el.offsetWidth, h = el.offsetHeight;
    const top = sc.scrollTop + HEADER_H, bottom = sc.scrollTop + sc.clientHeight;
    const left = sc.scrollLeft, right = sc.scrollLeft + sc.clientWidth - labelsW;
    const below = HEADER_H + peek.y + 6, above = HEADER_H + peek.top - 6 - h;
    const y = below + h <= bottom ? below : above >= top ? above : Math.max(top, bottom - h);
    const x = Math.max(left + 8, Math.min(peek.x - 12, right - w - 8));
    el.style.top = `${y}px`;
    el.style.left = `${Math.max(8, x)}px`;
  });
  /** Where the card was dragged to, for this selection only: closing it (or picking something else) puts it back. */
  const [moved, setMoved] = useState<{ x: number; y: number; for: string } | null>(null);
  useEffect(() => setMoved(null), [selected]);
  const auto = cardPos && cardPos.for === selected ? cardPos : null;
  const placed = moved && moved.for === selected ? moved : auto;
  /** Dragging the card by its top (not its buttons): it stays where you let go until it closes. */
  const grabCard = (e: React.PointerEvent) => {
    if (e.button !== 0 || !selected || !placed || (e.target as Element).closest('button, input, textarea, select, a')) return;
    e.preventDefault();
    const id = selected;
    const start = { x: e.clientX, y: e.clientY, px: placed.x, py: placed.y };
    const el = cardEl.current;
    const move = (ev: PointerEvent) => {
      const w = el?.offsetWidth ?? 288;
      const x = Math.max(0, Math.min(start.px + ev.clientX - start.x, layout.width - Math.min(w, 80)));
      const y = Math.max(-HEADER_H, start.py + ev.clientY - start.y);
      setMoved({ x, y, for: id });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.classList.remove('dragging-card'); };
    document.body.classList.add('dragging-card');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className={`chart${busy ? ' busy' : ''}${reorder ? ' busy-reorder' : ''}`} ref={scroller} style={{ '--k': layout.scale } as CSSProperties}>
      {adder && props.onAddAt && (
        <AddHere doc={doc} theme={theme} at={adder} onClose={() => setAdder(null)}
          onPick={(phaseId, lane) => { setAdder(null); props.onAddAt!(adder.iniId, adder.day, phaseId, lane); }} />
      )}
      <div className={`chart-labels${reorder ? ' reordering' : ''}`} ref={labels}>
        <div className="chart-labels-head" style={{ height: HEADER_H, position: 'sticky', top: 0, background: 'var(--bg)', zIndex: 3 }}>
          {props.onToggleAll && layout.rows.some((r) => r.canToggle) && (
            <div className="group-toggles">
              <button className="link" onClick={() => props.onToggleAll!(false)} disabled={layout.rows.every((r) => !r.canToggle || r.expanded)}>
                <Icon name="expandAll" size={12} /> Expand all
              </button>
              <button className="link" onClick={() => props.onToggleAll!(true)} disabled={layout.rows.every((r) => !r.canToggle || !r.expanded)}>
                <Icon name="collapseAll" size={12} /> Collapse all
              </button>
            </div>
          )}
        </div>
        {layout.rows.map((r) => (
          <Label key={r.key} row={r} theme={theme} onToggle={props.onToggle} onOpen={r.kind === 'vision' && props.canOpenGroup && !props.canOpenGroup(r.visionId) ? undefined : props.onOpenGroup}
            team={r.kind === 'initiative' && r.initiativeId ? props.teamOf?.(r.initiativeId) ?? null : null} openLabel={props.openGroupLabel} onLanes={props.onLanes} defaultLanes={doc.lanes}
            onSelectInitiative={(id) => { if (!nameClick.current) props.onSelectInitiative?.(id); }} onSelectVision={(id) => { if (!nameClick.current) props.onSelectVision?.(id); }} onAddRow={props.onAddRow}
            onGrab={grabFor(r)} dragging={reorder?.key === r.key}
            onRename={props.readOnly ? undefined
              : r.kind === 'task' && r.itemId && props.onRenamePhase ? (t) => props.onRenamePhase!(r.itemId!, t || null)
              : props.onRename && (r.kind === 'initiative' || (r.kind === 'vision' && r.line >= 0 && !r.undecided))
                ? (t) => { if (t) props.onRename!(r.kind === 'vision' ? 'vision' : 'initiative', r.kind === 'vision' ? r.visionId : r.initiativeId!, t); } : undefined}
            editValue={r.kind === 'task' && r.itemId ? doc.itemById.get(r.itemId)?.label ?? '' : undefined}
            editPlaceholder={r.kind === 'task' && r.itemId ? doc.phaseById.get(doc.itemById.get(r.itemId)?.phase ?? '')?.name : undefined}
            onSelectTask={r.kind === 'task' && r.itemId ? () => { if (!nameClick.current) props.onSelect(r.itemId!); } : undefined}
            onHover={(over) => { if (!busyRef.current) setLaneHover(over ? r.key : null); }} lit={!!lane && r.y >= lane.y && r.y < lane.y + lane.h}
            on={!!selected && ((r.kind === 'initiative' && (selected === `#${r.initiativeId}` || doc.itemById.get(selected)?.initiativeId === r.initiativeId)) || (r.kind === 'vision' && selected === `@${r.visionId}`))} />
        ))}
        {reorder && (reorder.onto
          ? <div className="drop-onto" style={{ top: HEADER_H + reorder.onto.y + 2, height: reorder.onto.h - 4 }} />
          : <div className="goal-drop" style={{ top: HEADER_H + reorder.at - 1, left: reorder.left }} />)}
      </div>
      <div className={`chart-scroll${picking ? ' picking' : ''}`} ref={area}
        onClick={(e) => { if (e.target === e.currentTarget) props.onSelect(null); }}>
        <div style={{ position: 'relative', width: layout.width, minHeight: '100%' }}>
          <div className="chart-months" style={{ height: HEADER_H }}>
            {layout.yearMarks.map((m) => (
              <div key={`y${m.year}`} className="year-mark" style={{ left: m.x }}><span>{m.year}</span></div>
            ))}
            {layout.months.map((m) => (
              <div key={m.x} className={m.current ? 'month current' : 'month'} style={{ left: m.x, width: m.w }}>{m.label}</div>
            ))}
            {/* Centred on the line, but kept inside the chart so it never reads "day" at either edge (the label is 36px wide). */}
            {/* A plan pinned to another day says which, so a Today line that doesn't move is never a mystery. */}
            {layout.todayX !== null && (doc.today !== undefined && doc.today !== todayDay()
              ? <div className="today-label" style={{ left: todayLabelLeft(layout.todayX, layout.width) }} data-tip={`This plan is pinned to ${formatLong(doc.today)}. To follow the real date: ⋯ › Customise › Timeline.`}>{formatShort(doc.today)}</div>
              : <div className="today-label" style={{ left: todayLabelLeft(layout.todayX, layout.width) }}>Today</div>)}
          </div>
          <svg width={layout.width} height={layout.height + 8} className={`chart-svg${linkEditing && (hover || selected) ? ' linking' : ''}`} fontFamily={theme.font}
            onMouseMove={onSvgMove} onMouseLeave={() => { setPeek(null); setLaneHover(null); }} onPointerDown={onPointerDown} onDoubleClick={onSvgDoubleClick} onContextMenu={onSvgDoubleClick}
            onClick={(e) => {
              if ((e.target as Element).closest('[role="button"]') || suppressClick.current) return;
              // A summary bar (Quarters) stands for several timelines: a click opens the one under the pointer.
              if ((e.target as Element).closest('[data-pill]')) {
                const box = e.currentTarget.getBoundingClientRect();
                const x = e.clientX - box.left;
                const y = e.clientY - box.top;
                const row = layout.rows.find((r) => r.spots && y >= r.y && y < r.y + r.h);
                const hits = (row?.spots ?? []).filter((s) => !s.launch && x >= s.x && x < s.x + s.w).sort((a, b) => a.w - b.w);
                if (row && hits[0]) {
                  if (selected === hits[0].id) { props.onSelect(null); return; }
                  setAnchor({ x, y: row.y + row.h / 2 + 11, top: row.y + row.h / 2 - 11 });
                  props.onSelect(hits[0].id);
                  return;
                }
              }
              if (selected) props.onSelect(null);
              if (props.multi?.length) props.onMulti?.([]);
            }}>
            <MarkDefs layout={layout} theme={theme} />
            {lane && <rect x={0} y={lane.y} width={layout.width} height={lane.h} fill={theme.hover} style={{ pointerEvents: 'none' }} />}
            <Grid layout={layout} theme={theme} onFreeze={props.readOnly ? undefined : props.onFreeze} />
            {layout.todayX !== null && <line x1={layout.todayX} x2={layout.todayX} y1={0} y2={layout.height + 8} stroke={theme.text} strokeWidth="1" opacity="0.7" />}
            <DepLines layout={layout} theme={theme} focus={selected} peek={link ? null : hover} all={props.allDeps} related={related} layer="under" onJump={selectItem} />
            {(props.baseline || props.ghost) && <Overlays doc={doc} layout={layout} theme={theme} ghost={props.ghost ?? null} baseline={props.baseline ?? null} />}
            {linkEditing && !drag && <LinkEditor layer="under" />}
            {layout.rows.map((r) => <RowMarks key={r.key} row={r} theme={theme} handlers={props.readOnly && !selected ? { ...handlers } : handlers} drag={drag} scale={layout.scale} />)}
            <FreezeLabels layout={layout} theme={theme} onFreeze={props.readOnly ? undefined : props.onFreeze} />
            <DepLines layout={layout} theme={theme} focus={selected} peek={link ? null : hover} all={props.allDeps} related={related} layer="over" onJump={selectItem} />
            <DepLines layout={layout} theme={theme} focus={selected} peek={link ? null : hover} all={props.allDeps} related={related} layer="labels" onJump={selectItem} />
            {linkEditing && !drag && <LinkEditor layer="over" />}
            {linkEditing && !drag && !busy && props.onMoveSeam && seams.map((m) => (
              // The seam between two joined phases: drag it to move both, hover it to disconnect them.
              <g key={`seam:${m.key}`} className={`seam${hoverDep === m.key ? ' on' : ''}`} onPointerDown={(e) => startSeam(m, e)}
                onMouseEnter={() => { keep(); setHoverDep(m.key); }} onMouseLeave={leave} style={{ cursor: 'col-resize' }}>
                <title>Drag to move where one ends and the next starts</title>
                <rect x={m.x - 5} y={m.y} width={10} height={m.h} fill="transparent" />
                {hoverDep === m.key && <line x1={m.x} x2={m.x} y1={m.y - 3} y2={m.y + m.h + 3} stroke={theme.text} strokeWidth="2" strokeLinecap="round" style={{ pointerEvents: 'none' }} />}
              </g>
            ))}
          </svg>
          {barTip && !busy && !renaming && (
            <div className="bar-tip" role="tooltip" style={{ left: Math.max(4, Math.min(barTip.x, layout.width - 360)), top: HEADER_H + barTip.y - 6 }}><span className="bar-tip-name">{barTip.text}</span>{barTip.when && <span className="bar-tip-when">{barTip.when}</span>}</div>
          )}
          {hoverDep && linkEditing && props.onUnlink && !busy && (() => {
            // The hovered line's card: the link in words, how much room it leaves, and what you can do with it.
            const d = layout.deps.find((x) => `${x.from}>${x.to}` === hoverDep);
            const s = d && doc.itemById.get(d.from);
            const t = d && doc.itemById.get(d.to);
            const seam = seams.find((m) => m.key === hoverDep);
            const mid = d?.mid ?? (seam && { x: seam.x, y: seam.y + seam.h });
            if (!d || !mid || !s || !t) return null;
            const other = (hover ?? selected) === s.id ? t : s;
            const gap = d.done ? `${itemTitle(doc, s)} is done`
              : d.slack === undefined ? null
              : d.slack < 0 ? `${-d.slack} day${d.slack === -1 ? '' : 's'} late`
              : d.slack === 0 ? 'No days to spare' : `${d.slack} day${d.slack === 1 ? '' : 's'} to spare`;
            const tone = depTone(d);
            return (
              <div className="dep-card" role="dialog" aria-label="Dependency" onMouseEnter={keep} onMouseLeave={leave} onPointerDown={(e) => e.stopPropagation()}
                style={{ left: Math.max(8, Math.min(mid.x - 150, layout.width - 316)), top: HEADER_H + mid.y + 12 }}>
                <div className="dep-card-title">{itemTitle(doc, t)} waits for {itemTitle(doc, s)}</div>
                <div className="dep-card-when">
                  {isEvent(doc, s) ? formatShort(s.start) : `Ends ${formatShort(s.end)}`} · {itemTitle(doc, t)} {isEvent(doc, t) ? 'is' : 'starts'} {formatShort(t.start)}
                  {gap && <> · <b style={tone === 'late' || tone === 'blocked' ? { color: toneColor(theme, 'risk') } : tone === 'tight' ? { color: toneColor(theme, 'watch') } : undefined}>{gap}</b></>}
                </div>
                <div className="dep-card-actions">
                  <button className="small" onClick={() => { setHoverDep(null); selectItem(other.id); }}>Go to {itemTitle(doc, other)}</button>
                  <button className="small dep-remove" onClick={() => { setHoverDep(null); props.onUnlink!(d.from, d.to); }}>{seam ? 'Disconnect' : 'Remove link'}</button>
                </div>
              </div>
            );
          })()}
          {drag && <div className="drag-tip" style={{ left: drag.x + 14, top: drag.y + 16 }}>{drag.label}</div>}
          {!!props.multi?.length && props.onMulti && (
            // Several picked with Cmd/Ctrl+click: what you can do with them.
            <div className="multi-bar" role="toolbar" aria-label="Selection">
              <span>{props.multi.length} selected</span>
              {props.onExportSelection && <button className="primary small" onClick={props.onExportSelection}><Icon name="export" size={12} /> Export…</button>}
              <button className="small" onClick={() => props.onMulti!([])}>Clear</button>
            </div>
          )}
          {renaming && (
            <input className="bar-edit" autoFocus defaultValue={renaming.value} placeholder={renaming.placeholder} aria-label="Name"
              style={{ left: renaming.x, top: HEADER_H + renaming.y - 13, width: renaming.w }}
              onFocus={(e) => e.currentTarget.select()} onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') setRenaming(null);
                else if (e.key === 'Enter') e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const r = renaming;
                setRenaming(null);
                if (!r) return;
                const v = e.currentTarget.value.replace(/\s+/g, ' ').trim();
                if (v !== r.value) props.onRenamePhase?.(r.id, v || null);
              }} />
          )}
          {link && (() => {
            const b = area.current?.querySelector('svg')?.getBoundingClientRect();
            const name = (id: string) => { const it = doc.itemById.get(id); return it ? itemTitle(doc, it) : id; };
            return b ? <div className="drag-tip" style={{ left: b.left + link.x2 + 14, top: b.top + link.y2 + 16 }}>{link.dir === 'out'
              ? (link.to ? `${name(link.to)} waits on ${name(link.from)}` : 'Drop on the phase that waits on this one')
              : (link.to ? `${name(link.from)} waits on ${name(link.to)}` : 'Drop on the phase this one waits on')}</div> : null;
          })()}
          {peek && !anchor && (
            <div className="peek" role="tooltip" ref={peekEl} style={{ left: Math.max(8, Math.min(peek.x - 12, layout.width - 288)), top: HEADER_H + peek.y + 6 }}>
              {/* Why the group is red or amber, first. */}
              {peek.status && (peek.status.tone === 'risk' || peek.status.tone === 'watch') && (
                <div className="peek-status" style={{ color: toneColor(theme, 'watch') }}>{peek.status.text}</div>
              )}
              {peek.launches.length > 0 ? (
                peek.launches.map((s, i) => (
                  <div key={i} className="peek-row">
                    <span className="peek-diamond" style={{ background: s.color }} />
                    <span><strong>{s.title}</strong><span className="peek-when">{s.when}{s.flags ? ` · ${s.flags}` : ''}</span></span>
                  </div>
                ))
              ) : (
                <>
                  <div className="peek-date">{peek.date}</div>
                  {peek.bars.length === 0 && <div className="peek-when">Nothing scheduled</div>}
                  {peek.bars.map((s, i) => (
                    <div key={i} className="peek-row">
                      <span className="peek-swatch" style={{ background: s.color }} />
                      <span><strong>{s.title}</strong><span className="peek-when">{s.when}{s.flags ? ` · ${s.flags}` : ''}{s.late ? ' · late' : ''}</span></span>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
          {cards && ini && iniPop && anchor && (
            <div className="popover" role="dialog" aria-label={ini.title} ref={cardEl}
              style={{ left: placed ? placed.x : popX, top: HEADER_H + (placed ? placed.y : popY), width: popW, visibility: placed ? undefined : 'hidden' }}>
              <div className="popover-head card-grip" onPointerDown={grabCard}>
                {(() => {
                  // Blocked gets its own red chip; other risks read as "At risk" in amber.
                  const blocked = !!ini.blocked && !ini.maybe && iniPop.st.tone === 'risk';
                  const c = toneColor(theme, blocked ? 'risk' : iniPop.st.tone === 'risk' ? 'watch' : iniPop.st.tone);
                  return (
                    <span className="chip" style={{ background: c + '22', color: c }}>
                      {blocked ? 'Blocked' : { risk: 'At risk', watch: 'Watch', ok: 'On track', done: 'Done', maybe: 'Not committed' }[iniPop.st.tone]}
                    </span>
                  );
                })()}
                <button className="icon-btn close-btn" aria-label="Close" onClick={() => props.onSelect(null)}><Icon name="close" size={16} strokeWidth={1.75} /></button>
              </div>
              <div className="popover-title">{ini.title}</div>
              {ini.description && <p className="popover-about">{ini.description}</p>}
              <div className="popover-when">{iniPop.when}</div>
              {iniPop.facts.length > 0 && (
                <dl className="facts">
                  {iniPop.facts.map((f) => (
                    <div key={f.k}><dt>{f.k}</dt><dd style={f.tone ? { color: toneColor(theme, f.tone === 'risk' ? 'risk' : 'watch') } : undefined}>{f.v}</dd></div>
                  ))}
                </dl>
              )}
              {props.renderPopoverActions?.(`#${ini.id}`)}
            </div>
          )}
          {popover && cardAt && (
            // The selected phase's card: name and dates, a problem if there is one, what it waits on, and its actions.
            <div className="popover phase-card" role="dialog" aria-label={itemTitle(doc, popover.item)} onPointerDown={(e) => e.stopPropagation()}
              ref={cardEl}
              style={placed ? { left: placed.x, top: HEADER_H + placed.y } : { left: Math.max(8, Math.min(cardAt.x, layout.width - 296)), top: HEADER_H + (cardAt.y + 8 + 300 < layout.height + 120 ? cardAt.y + 8 : Math.max(0, cardAt.top - 300)), visibility: 'hidden' }}>
              <div className="pc-head card-grip" onPointerDown={grabCard}>
                <div className="pc-name">
                  <span className="pc-type" style={{ background: popover.c.soft, color: popover.c.text, borderColor: popover.c.border }}>
                    {isEvent(doc, popover.item)
                      ? <span className="sw-ms" style={{ background: popover.c.border, borderColor: popover.c.border }} />
                      : <span className={`sw-bar ${popover.ph.style}`} style={{ background: popover.c.fill, borderColor: popover.c.border }} />}
                    {popover.ph.name}
                  </span>
                  <div className="pc-title">{itemTitle(doc, popover.item)}</div>
                  <div className="pc-when">{popover.when}{popover.weeks > 1 && !isEvent(doc, popover.item) ? ` · ${popover.weeks} weeks` : ''}</div>
                </div>
                <button className="icon-btn close-btn" aria-label="Close" onClick={() => props.onSelect(null)}><Icon name="close" size={16} strokeWidth={1.75} /></button>
              </div>
              {props.renderPhaseEdit && (
                <div className="segmented pc-tabs" role="tablist" aria-label="Phase">
                  {([['overview', 'Overview'], ['edit', 'Edit']] as const).map(([k, l]) => (
                    <button key={k} role="tab" aria-selected={cardTab === k} aria-pressed={cardTab === k} onClick={() => setCardTab(k)}>{l}</button>
                  ))}
                </div>
              )}
              {props.renderPhaseEdit && cardTab === 'edit' ? <div className="pc-body" role="tabpanel">{props.renderPhaseEdit(popover.item.id)}</div> : (<>
              {popover.facts.filter((f) => f.tone).map((f) => (
                <div key={`${f.k}:${f.v}`} className={`pc-problem ${f.tone}`}>
                  <span>{f.k === 'Problem' ? '' : `${f.k}: `}{f.v}</span>
                  {f.issue && props.onIssueOptions && f.issue.kind !== 'diagnostic' && f.issue.kind !== 'stale' && (
                    <button className="link small" onClick={() => props.onIssueOptions!(f.issue!)}><Icon name="sparkle" size={11} /> Find options</button>
                  )}
                </div>
              ))}
              {([['Depends on', popover.after], ['Required for', popover.before]] as const).map(([head, list]) => {
                const canAdd = !!props.onLink && !props.readOnly;
                if (!list.length && !canAdd) return null;
                const dir = head === 'Depends on' ? 'after' : 'before';
                return (
                  <div key={head} className={`pc-deps${adding === dir ? ' adding' : ''}`}>
                    <div className="pc-deps-head">
                      <span>{head}{list.length > 0 ? ` · ${list.length}` : ''}</span>
                      {canAdd && (
                        <span className="pc-deps-actions">
                          <button className={`link small pc-deps-pick${picking === dir ? ' on' : ''}`} aria-pressed={picking === dir}
                            onClick={() => { setAdding(null); setPicking(picking === dir ? null : dir); }}
                            title={head === 'Depends on' ? 'Click what it depends on, on the chart' : 'Click what needs it, on the chart'}>
                            <Icon name="target" size={12} /> {picking === dir ? 'Picking…' : 'Pick on chart'}
                          </button>
                          {adding !== dir && (
                            <button className="link small pc-deps-add" onClick={() => { setPicking(null); setAdding(dir); }} aria-label={head === 'Depends on' ? 'Add a phase this one depends on' : 'Add a phase that needs this one'}>
                              <Icon name="plus" size={12} /> Add
                            </button>
                          )}
                        </span>
                      )}
                    </div>
                    {canAdd && adding === dir && (
                      <DepPicker doc={doc} item={popover.item} dir={dir} theme={theme} onClose={() => setAdding(null)}
                        onPick={(id) => { if (dir === 'after') props.onLink!(id, popover.item.id); else props.onLink!(popover.item.id, id); }} />
                    )}
                    {list.map((a) => {
                      // Depends on: `a` comes first. Required for: this phase does.
                      const [from, to] = head === 'Depends on' ? [a.id, popover.item.id] : [popover.item.id, a.id];
                      const me = itemTitle(doc, popover.item);
                      const tone = depTone({ blocked: false, slack: a.slack, done: a.done });
                      return (
                        <div key={a.id} className={`pc-dep${a.done ? ' done' : ''}`}>
                          <button className="pc-dep-open" onClick={() => selectItem(a.id)} title={`Open ${a.title}`}>
                            <span className={a.ev ? 'sw-ms' : 'sw-bar'} style={{ background: a.color, borderColor: a.border }} />
                            <span className="pc-dep-title">{a.title}</span>
                            <span className="pc-dep-when">{a.done ? 'Done' : a.when}</span>
                            {!a.done && (
                              <span className={`pc-dep-slack ${tone}`} title={a.slack < 0 ? `${-a.slack} days late` : `${a.slack} days to spare`}>{slackText({ slack: a.slack })}</span>
                            )}
                          </button>
                          {props.onUnlink && !props.readOnly && (
                            <button className="icon-btn small pc-dep-x" onClick={() => props.onUnlink!(from, to)}
                              aria-label={head === 'Depends on' ? `${me} no longer depends on ${a.title}` : `${a.title} no longer depends on ${me}`}
                              title="Remove this dependency">
                              <Icon name="close" size={14} strokeWidth={2} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              <Questions key={`questions:${popover.item.id}`} doc={doc} it={popover.item} commit={props.readOnly ? undefined : props.onQuestions} />
              {props.renderPopoverActions?.(popover.item.id)}
              </>)}
            </div>
          )}
          {picking && popover && (
            <div className="pick-banner" role="status">
              <span>Click a phase or launch: {picking === 'after' ? `${itemTitle(doc, popover.item)} will depend on it` : `it will need ${itemTitle(doc, popover.item)}`}. Drag the chart to move around.</span>
              <button className="small primary" onClick={() => setPicking(null)}>Done</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const LANE_CHOICES: Array<{ mode: LaneMode; name: string; hint: string }> = [
  { mode: 'auto', name: 'Auto', hint: 'One line, with extra lanes only where phases overlap' },
  { mode: 'one', name: 'One line', hint: 'Everything on one line, even when phases overlap' },
  { mode: 'split', name: 'A lane per phase', hint: 'Each phase on its own lane' },
];

/** The lanes button on an initiative's name: choose one line, auto or a lane per phase. */
function LanesMenu({ row, defaultMode, onLanes }: { row: Row; defaultMode: LaneMode; onLanes: (id: string, mode: LaneMode | null) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const info = row.lanes!;
  // Assist: overlapping phases squeezed onto one line.
  const squeezed = info.mode === 'one' && info.overlaps;
  const pick = (mode: LaneMode | null) => { setOpen(false); onLanes(row.initiativeId!, mode); };
  return (
    <div className="lanes-menu" ref={ref}>
      <button className={`label-open lanes-btn${squeezed ? ' warn' : ''}${info.own ? ' set' : ''}`} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Lanes for ${row.title}`} data-tip={squeezed ? 'Phases overlap on one line · choose lanes' : 'Lanes'} onClick={() => setOpen(!open)}>
        <Icon name="lanes" size={13} />
      </button>
      {open && (
        <div className="lanes-pop" role="menu" aria-label={`Lanes for ${row.title}`}>
          {squeezed && <p className="lanes-note">Some phases overlap and are drawn over each other. Auto gives them their own lanes.</p>}
          {LANE_CHOICES.map((c) => (
            <button key={c.mode} role="menuitemradio" aria-checked={info.mode === c.mode} onClick={() => pick(c.mode)}>
              <span className="lanes-check">{info.mode === c.mode && <Icon name="check" size={12} />}</span>
              <span><b>{c.name}{c.mode === 'auto' && info.overlaps && info.mode !== 'auto' ? ' (recommended)' : ''}</b><small>{c.hint}</small></span>
            </button>
          ))}
          {info.own && (
            <button role="menuitem" className="lanes-reset" onClick={() => pick(null)}>
              <span className="lanes-check" /><span>Use the plan's default ({LANE_CHOICES.find((c) => c.mode === defaultMode)!.name})</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** "Add here": every kind of phase, timelines first, then milestones. */
function AddHere({ doc, theme, at, onPick, onClose }: {
  doc: Doc; theme: Theme; at: { iniId: string; day: Day; x: number; y: number; lane: number; lanes: number }; onPick: (phaseId: string, lane: number) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  /** The line it goes on: the one clicked, another, or a new one under the rest. */
  const [line, setLine] = useState(at.lane);
  useEffect(() => {
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    document.addEventListener('mousedown', out);
    window.addEventListener('keydown', esc, true);
    window.addEventListener('scroll', onClose, true);
    return () => { document.removeEventListener('mousedown', out); window.removeEventListener('keydown', esc, true); window.removeEventListener('scroll', onClose, true); };
  }, [onClose]);
  const ini = doc.initiatives.find((i) => i.id === at.iniId);
  const suggested = nextPhase(doc, at.iniId, at.day)?.id;
  const bars = doc.phases.filter((p) => p.style !== 'milestone');
  const events = doc.phases.filter((p) => p.style === 'milestone');
  const h = 72 + 40 + bars.length * 33 + (events.length ? 40 + events.length * 33 : 0);
  const item = (p: (typeof doc.phases)[number]) => {
    const c = themedColors(phaseColors(p.color), theme);
    return (
      <button key={p.id} role="menuitem" className="menu-item" autoFocus={p.id === suggested} onClick={() => onPick(p.id, line)}>
        {p.style === 'milestone'
          ? <span className="sw-ms" style={{ background: c.border, borderColor: c.border }} />
          : <span className={`sw-bar ${p.style}`} style={{ background: c.fill, borderColor: c.border }} />}
        <span className="grow">{p.name}</span>
        {p.anywhere && <span className="faint small">waiting on others</span>}
      </button>
    );
  };
  return (
    <div ref={ref} className="menu add-here" role="menu" aria-label="Add here"
      style={{ position: 'fixed', left: Math.max(8, Math.min(at.x, window.innerWidth - 268)), top: Math.max(8, Math.min(at.y + 8, window.innerHeight - h - 8)), right: 'auto', width: 260 }}>
      <div className="add-here-h"><b>Add from {formatShort(at.day)}</b><span>{ini?.title ?? 'this initiative'}</span></div>
      <div className="add-here-lines" role="group" aria-label="Line">
        <span className="faint small">Line</span>
        <div className="segmented">
          {Array.from({ length: at.lanes }, (_, i) => i + 1).map((n) => (
            <button key={n} className="small" aria-pressed={line === n} onClick={() => setLine(n)}>{n}</button>
          ))}
          <button className="small" aria-pressed={line === at.lanes + 1} onClick={() => setLine(at.lanes + 1)} title="Under the others, on a line of its own">+ New line</button>
        </div>
      </div>
      {bars.length > 0 && <div className="menu-h sub">Timeline</div>}
      {bars.map(item)}
      {events.length > 0 && <><div className="menu-sep" /><div className="menu-h sub">Milestone</div>{events.map(item)}</>}
    </div>
  );
}

/** Left padding for a row: initiatives line up with their goal's name, which sits after the 24px chevron and a 6px gap. */
const indent = (depth: number) => 8 + (depth ? 30 + (depth - 1) * 18 : 0);

function Label({ row, theme, onToggle, onOpen, openLabel = 'Open', onLanes, defaultLanes = 'auto', onSelectInitiative, onSelectVision, onAddRow, on, onGrab, dragging, onHover, lit, onRename, editValue, editPlaceholder, onSelectTask, team }: {
  row: Row; theme: Theme; onToggle: (id: string) => void; onOpen?: (id: string) => void; openLabel?: string;
  onGrab?: (row: Row, e: React.PointerEvent) => void; dragging?: boolean;
  onHover?: (over: boolean) => void; lit?: boolean; onRename?: (title: string) => void;
  /** Phase rows: the name of its own (empty = the phase's name), shown when editing. */
  editValue?: string; editPlaceholder?: string; onSelectTask?: () => void;
  team?: { name: string; open: () => void } | null;
  onLanes?: (id: string, mode: LaneMode | null) => void; defaultLanes?: LaneMode;
  onSelectInitiative?: (id: string) => void; onSelectVision?: (id: string) => void; onAddRow?: (visionId: string | null) => void; on?: boolean;
}) {
  if (row.kind === 'add') {
    return (
      <div className="label label-add" style={{ height: row.h, paddingLeft: indent(row.depth) }}>
        {onAddRow && <button className="add-row" onClick={() => onAddRow(row.addTo ?? null)}><Icon name="plus" size={12} strokeWidth={2} /> {row.title}</button>}
      </div>
    );
  }
  const flag = row.status && (row.status.tone === 'risk' || row.status.tone === 'watch');
  const select = row.kind === 'initiative' && onSelectInitiative ? () => onSelectInitiative(row.initiativeId!)
    : row.kind === 'vision' && onSelectVision && row.visionId ? () => onSelectVision(row.visionId)
    : row.kind === 'task' && onSelectTask ? onSelectTask : null;
  const [editing, setEditing] = useState(false);
  const start = editValue ?? row.title;
  const finish = (value: string | null) => {
    setEditing(false);
    if (value === null) return;
    const t = value.replace(/\s+/g, ' ').trim();
    if (t !== start) onRename?.(t);
  };
  return (
    <div className={`label label-${row.kind}${row.undecided ? ' undecided' : ''}${on ? ' on' : ''}${onGrab ? ' movable' : ''}${dragging ? ' dragging' : ''}${lit ? ' lit' : ''}`}
      onMouseEnter={onHover && (() => onHover(true))} onMouseLeave={onHover && (() => onHover(false))}
      onPointerDown={onGrab ? (e) => { if (!(e.target as HTMLElement).closest('.toggle, .label-open, .blocked-tag, .team-tag, [role="menu"]')) onGrab(row, e); } : undefined}
      // A row with several lanes keeps its name level with the first one.
      style={{ height: row.h, paddingLeft: indent(row.depth), ...(row.kind === 'initiative' && (row.lanes?.count ?? 1) > 1 ? { alignItems: 'flex-start', paddingTop: 'calc(9px * var(--k, 1))' } : {}) }}>
      {row.canToggle ? (
        <button className="toggle" aria-expanded={row.expanded} aria-label={`${row.expanded ? 'Collapse' : 'Expand'} ${row.title}`} onClick={() => onToggle(row.visionId)}>
          <Icon name="chevron" size={12} style={{ transform: row.expanded ? 'rotate(90deg)' : undefined }} />
        </button>
      ) : row.kind === 'vision' ? <span className="toggle-space" /> : null}
      {row.kind === 'task' && row.phaseColor && <span className="swatch" style={{ background: themedColors(row.phaseColor, theme).fill, borderColor: themedColors(row.phaseColor, theme).border }} />}
      {editing
        ? <input className="label-edit" defaultValue={start} placeholder={editPlaceholder} aria-label={`Rename ${row.title}`} autoFocus
            onFocus={(e) => e.currentTarget.select()} onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') finish(e.currentTarget.value); else if (e.key === 'Escape') finish(null); }}
            onBlur={(e) => finish(e.currentTarget.value)} />
        : select ? <button className="label-text label-btn" onClick={select} onDoubleClick={onRename ? () => setEditing(true) : undefined}
            title={row.description ?? (onRename ? 'Double-click to rename' : undefined)}>{row.title}</button>
        : <span className="label-text" title={row.description}>{row.title}</span>}
      {row.blocked !== undefined && <span className="blocked-tag" tabIndex={0} data-tip={row.blocked ? `Blocked: ${row.blocked}` : 'Blocked (no reason given)'}>Blocked</span>}
      {onLanes && row.lanes && <LanesMenu row={row} defaultMode={defaultLanes} onLanes={onLanes} />}
      {team && <button className="team-tag" title={`From ${team.name}. Click to open that plan.`} onClick={(e) => { e.stopPropagation(); team.open(); }}>{team.name}</button>}
      {flag && (() => {
        // A parent row lists every problem under it; a single one reads as it is.
        const tip = row.problems && row.problems.length > 1 ? `${row.problems.length} problems:\n${row.problems.map((p) => `• ${p}`).join('\n')}` : row.problems?.[0] ?? row.status!.text;
        return <span className="dot status-dot" tabIndex={0} role="img" aria-label={tip} data-tip={tip} style={{ background: toneColor(theme, row.status!.tone) }} />;
      })()}
      {onGrab && <span className="grip" title="Drag to reorder" aria-hidden><Icon name="grip" size={14} strokeWidth={2.4} /></span>}
      {onOpen && row.kind === 'section' && (
        <button className="section-open" title={`${openLabel}: ${row.title}`} aria-label={`${openLabel}: ${row.title}`} onClick={() => onOpen(row.visionId)}>
          Open <Icon name="right" size={11} />
        </button>
      )}
      {onOpen && row.kind === 'vision' && (
        <button className="label-open" title={`${openLabel}: ${row.title}`} aria-label={`${openLabel}: ${row.title}`} onClick={() => onOpen(row.visionId)}>
          <Icon name="right" size={12} />
        </button>
      )}
    </div>
  );
}

/** Outlines where a proposed change would put things, and thin lines where a baseline had them. */
function Overlays({ doc, layout, theme, ghost, baseline }: { doc: Doc; layout: Layout; theme: Theme; ghost: Doc | null; baseline: Doc | null }) {
  const X = (d: Day) => Math.round((d - layout.start) * layout.ppd);
  const shown = new Set(layout.rows.filter((r) => r.kind === 'initiative' || r.kind === 'task').map((r) => r.initiativeId));
  const out: ReactNode[] = [];
  for (const it of doc.items) {
    const y = layout.itemY.get(it.id);
    if (y === undefined || !shown.has(it.initiativeId)) continue;
    const ms = isEvent(doc, it);
    const b = baseline?.itemById.get(it.id);
    if (b && (b.start !== it.start || b.end !== it.end)) {
      out.push(ms
        ? <rect key={`b${it.id}`} x={X(b.start) - 3} y={y + 12} width={6} height={6} transform={`rotate(45 ${X(b.start)} ${y + 15})`} fill={theme.faint} opacity="0.7"><title>Baseline: {formatShort(b.start)}</title></rect>
        : <rect key={`b${it.id}`} x={X(b.start)} y={y + 13} width={Math.max(3, X(b.end + 1) - X(b.start))} height={3} rx="1.5" fill={theme.faint} opacity="0.7"><title>Baseline: {formatShort(b.start)} – {formatShort(b.end)}</title></rect>);
    }
    const g = ghost?.itemById.get(it.id);
    if (g && (g.start !== it.start || g.end !== it.end)) {
      const cx = X(g.start);
      out.push(ms
        ? <rect key={`g${it.id}`} x={cx - 7} y={y - 7} width={14} height={14} transform={`rotate(45 ${cx} ${y})`} fill="none" stroke={theme.accent} strokeWidth="1.5" strokeDasharray="3 2" />
        : <rect key={`g${it.id}`} x={X(g.start) + 0.75} y={y - 11} width={Math.max(6, X(g.end + 1) - X(g.start)) - 1.5} height={22} rx="5" fill={theme.accent} fillOpacity="0.08" stroke={theme.accent} strokeWidth="1.5" strokeDasharray="4 3" />);
    }
  }
  return <g style={{ pointerEvents: 'none' }}>{out}</g>;
}

/**
 * Search for a phase to link to `item`: one it depends on (`after`) or one that needs it (`before`). Each match shows
 * how much room the link would leave ("6d", or "3d late"); one that would make a loop is shown but can't be picked.
 */
function DepPicker({ doc, item, dir, theme, onPick, onClose }: {
  doc: Doc; item: Item; dir: 'after' | 'before'; theme: Theme; onPick: (id: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  /** Whether `from` waits on `target`, directly or further back. */
  const waitsOn = (from: Item, target: string, seen = new Set<string>()): boolean => {
    for (const id of from.after) {
      if (id === target) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      const x = doc.itemById.get(id);
      if (x && waitsOn(x, target, seen)) return true;
    }
    return false;
  };
  const linked = new Set(dir === 'after' ? item.after : dependentsOf(doc, item.id).map((x) => x.id));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = doc.items
    .filter((x) => x.id !== item.id && !linked.has(x.id))
    .map((x) => {
      const ini = doc.initiatives.find((i) => i.id === x.initiativeId);
      const ph = doc.phaseById.get(x.phase);
      const title = itemTitle(doc, x);
      const hay = `${title} ${ini?.title ?? ''} ${ph?.name ?? ''}`.toLowerCase();
      // Linking it would make a loop: it already waits on this phase (or this one on it), however far back.
      const loop = dir === 'after' ? waitsOn(x, item.id) : waitsOn(item, x.id);
      const slack = dir === 'after' ? item.start - earliestAfter(doc, x, item) : x.start - earliestAfter(doc, item, x);
      const ev = isEvent(doc, x);
      const c = themedColors(phaseColors(ph?.color ?? 'gray'), theme);
      return { x, title, hay, loop, slack, ev, c, sub: `${ini?.title ?? ''}${ph ? ` · ${ph.name}` : ''} · ${ev ? formatShort(x.start) : `ends ${formatShort(x.end)}`}` };
    })
    .filter((m) => words.every((w) => m.hay.includes(w)))
    // Same initiative first, then by date: the likeliest links are near it.
    .sort((a, b) => Number(a.loop) - Number(b.loop) || Number(b.x.initiativeId === item.initiativeId) - Number(a.x.initiativeId === item.initiativeId) || a.x.start - b.x.start)
    .slice(0, 8);
  const pickable = matches.filter((m) => !m.loop);
  // It stays open after a pick, emptied and ready for the next one: add several in a row, Esc or Done when finished.
  const input = useRef<HTMLInputElement>(null);
  const pick = (id: string) => { onPick(id); setQ(''); setAt(0); input.current?.focus(); };
  const cur = Math.min(at, Math.max(0, pickable.length - 1));
  return (
    <div className="dep-picker">
      <input ref={input} autoFocus value={q} placeholder={dir === 'after' ? 'Find what this depends on…' : 'Find what needs this…'}
        aria-label={dir === 'after' ? 'Find a phase this one depends on' : 'Find a phase that needs this one'}
        onChange={(e) => { setQ(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          else if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(cur + 1, pickable.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(cur - 1, 0)); }
          else if (e.key === 'Enter' && pickable[cur]) pick(pickable[cur]!.x.id);
        }} />
      <div className="dep-picker-list" role="listbox">
        {matches.length === 0 && <div className="dep-picker-empty">No phases match</div>}
        {matches.map((m) => {
          const tone = depTone({ blocked: false, slack: m.slack, done: m.x.done });
          return (
            <button key={m.x.id} role="option" aria-selected={!m.loop && pickable[cur] === m} disabled={m.loop}
              className={`dep-picker-opt${!m.loop && pickable[cur] === m ? ' on' : ''}`}
              onMouseEnter={() => { if (!m.loop) setAt(pickable.indexOf(m)); }} onClick={() => pick(m.x.id)}>
              <span className={m.ev ? 'sw-ms' : 'sw-bar'} style={{ background: m.ev ? m.c.border : m.c.fill, borderColor: m.c.border }} />
              <span className="dep-picker-text">
                <span className="dep-picker-title">{m.title}</span>
                <span className="dep-picker-sub">{m.loop ? (dir === 'after' ? 'Would make a loop: it already waits for this' : 'Would make a loop: this already waits for it') : m.sub}</span>
              </span>
              {!m.loop && !m.x.done && <span className={`pc-dep-slack ${tone}`}>{slackText({ slack: m.slack })}</span>}
            </button>
          );
        })}
      </div>
      <button className="link small" onClick={onClose}>Done</button>
    </div>
  );
}
