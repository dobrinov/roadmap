/**
 * Dependency lines: straight pieces at right angles with rounded corners, routed round the work on the chart.
 */

export interface Box { x: number; y: number; w: number; h: number }

/** A phase's bar or a launch's diamond, as a link sees it: its left and right ends, its middle line, top and bottom. */
export interface DepShape {
  ms: boolean; l: number; r: number; cy: number; top: number; bottom: number;
  /** A launch with room before its label: lines may leave from its right corner. */
  rightOpen?: boolean;
}

export type Pt = [number, number];
/** Which way a line heads where it leaves or arrives. */
export type Dir = 'left' | 'right' | 'down' | 'up';

const f = (n: number) => Math.round(n * 10) / 10;

/** A line through `pts` (right angles only), each corner rounded with radius `R` (less where a side is short). */
export function roundedPath(pts: Pt[], R = 6): string {
  if (pts.length < 2) return '';
  let d = `M${f(pts[0]![0])} ${f(pts[0]![1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1]!, [x, y] = pts[i]!, [nx, ny] = pts[i + 1]!;
    const lin = Math.hypot(x - px, y - py), lout = Math.hypot(nx - x, ny - y);
    const r = Math.min(R, lin / 2, lout / 2);
    const ax = x - ((x - px) / (lin || 1)) * r, ay = y - ((y - py) / (lin || 1)) * r;
    const bx = x + ((nx - x) / (lout || 1)) * r, by = y + ((ny - y) / (lout || 1)) * r;
    d += ` L${f(ax)} ${f(ay)} Q${f(x)} ${f(y)} ${f(bx)} ${f(by)}`;
  }
  const [ex, ey] = pts[pts.length - 1]!;
  return `${d} L${f(ex)} ${f(ey)}`;
}

/** Drops repeated points and points that don't turn, so every point left is a corner (or an end). */
export function corners(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 0.5 && Math.abs(last[1] - p[1]) < 0.5) continue;
    out.push(p);
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3) as [Pt, Pt, Pt];
      const straight = (Math.abs(a[0] - b[0]) < 0.5 && Math.abs(b[0] - c[0]) < 0.5) || (Math.abs(a[1] - b[1]) < 0.5 && Math.abs(b[1] - c[1]) < 0.5);
      if (!straight) break;
      out.splice(out.length - 2, 1);
    }
  }
  return out;
}

/** How far two stretches of one axis overlap. */
const span1 = (a1: number, a2: number, b1: number, b2: number) => Math.max(0, Math.min(Math.max(a1, a2), Math.max(b1, b2)) - Math.max(Math.min(a1, a2), Math.min(b1, b2)));

/** `a` moved `by` towards `b` (no further than halfway). */
function toward(a: Pt, b: Pt, by: number): Pt {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const k = Math.min(by, l / 2) / (l || 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

/** How many of `boxes` the straight piece a→b runs through. */
function hits(a: Pt, b: Pt, boxes: Box[]): number {
  const x1 = Math.min(a[0], b[0]), x2 = Math.max(a[0], b[0]), y1 = Math.min(a[1], b[1]), y2 = Math.max(a[1], b[1]);
  let n = 0;
  for (const o of boxes) if (x1 < o.x + o.w && x2 > o.x && y1 < o.y + o.h && y2 > o.y) n++;
  return n;
}

/**
 * The line for "`t` waits on `s`": straight pieces at right angles, with rounded corners, from the shape itself (a
 * bar's end or edge, a launch's corner, never the text after a launch) to the side of `t` it reaches most simply.
 * It tries the ways round that make sense (straight down, along then down, down then along, round through the gaps
 * between lines of work) and takes the one that crosses the fewest bars, launches and labels (`obstacles`), then
 * the shortest with the fewest corners. `lanes` are y positions between lines of work, where a line runs clear.
 */
/** A straight piece of a line already drawn, and which link it belongs to. */
export interface Drawn { a: Pt; b: Pt; from: string; to: string }

/** Where a line ends, and the way it is heading there (for its arrowhead). */
export interface LineEnd { x: number; y: number; dx: number; dy: number }

export interface Route { d: string; mid: { x: number; y: number }; crossings: number; pts: Pt[]; score: number; end: LineEnd }

const STEP: Record<Dir, Pt> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/**
 * A shape's connection points, one per side: every line on that side meets there. A bar: the middle of each end, a
 * point near its start on its top and near its end on its bottom. A launch: its corners (not the right one: its
 * date label is there). `dir` is the way a line leaving through that side heads; one arriving heads the other way.
 */
export function sides(x: DepShape): Array<{ side: 'left' | 'right' | 'top' | 'bottom'; x: number; y: number; out: Dir }> {
  const cx = (x.l + x.r) / 2;
  if (x.ms) {
    return [
      { side: 'left', x: x.l, y: x.cy, out: 'left' }, { side: 'top', x: cx, y: x.top, out: 'up' }, { side: 'bottom', x: cx, y: x.bottom, out: 'down' },
      ...(x.rightOpen ? [{ side: 'right' as const, x: x.r, y: x.cy, out: 'right' as const }] : []),
    ];
  }
  const inset = Math.min(18, (x.r - x.l) / 2);
  return [
    { side: 'left', x: x.l, y: x.cy, out: 'left' }, { side: 'right', x: x.r, y: x.cy, out: 'right' },
    { side: 'top', x: x.l + inset, y: x.top, out: 'up' }, { side: 'bottom', x: x.r - inset, y: x.bottom, out: 'down' },
  ];
}

const OPPOSITE: Record<Dir, Dir> = { left: 'right', right: 'left', up: 'down', down: 'up' };

/** How much less natural each side is for leaving (work flows out of its end) and for arriving (into its start). */
const EXIT_COST = { right: 0, bottom: 6, top: 24, left: 40 } as const;
/** A launch: out of its right corner (when its label leaves room) towards later work, else down or up. */
const MS_EXIT_COST = { right: 0, bottom: 26, top: 32, left: 40 } as const;
const ENTRY_COST = { left: 0, top: 6, bottom: 24, right: 40 } as const;
/** A launch: from the top, where the eye reads down to it; from below only when nothing else works. */
const MS_ENTRY_COST = { left: 50, top: 0, bottom: 60, right: 40 } as const;

/** The ways into a shape, one per side: lines into it from several places can share one. */
export function sharedEntries(t: DepShape): Array<{ x: number; y: number; dir: Dir }> {
  return sides(t).filter((p) => !(t.ms && p.side === 'right')).map((p) => ({ x: p.x, y: p.y, dir: OPPOSITE[p.out] }));
}

/**
 * The line for "`t` waits on `s`": straight pieces at right angles with rounded corners, from one of `s`'s
 * connection points to one of `t`'s (see `sides`), any side to any side. It tries the simple ways round (one corner,
 * or two through a lane between lines of work or a column beside them) and takes the one that crosses the fewest
 * bars, launches and labels (`obstacles`), runs least along other lines, and is shortest with the fewest corners,
 * favouring leaving from a bar's end and arriving at its start.
 */
export function routeDep(s: DepShape, t: DepShape, ctx: {
  obstacles?: Box[]; lanes?: number[]; drawn?: Drawn[];
  /** This link's ends: other lines from the same place or into the same place may share its path. */
  from?: string; to?: string;
  /** Arrive here (one of `sharedEntries(t)`), so lines into `t` from several places join into one. */
  entry?: { x: number; y: number; dir: Dir };
  /** Don't arrive heading these ways (a side another line keeps for itself). */
  avoid?: Dir[];
} = {}): Route | null {
  const OUT = 10, MIN = 5, pad = 2;
  /** How much of each end may touch a neighbour's margin (a bar a launch sits on reaches past its corners as the chart scales up). */
  const edge = Math.max(4, ((s.bottom - s.top) + (t.bottom - t.top)) / 4);
  /** How far before the work a line turns towards it: room for its arrowhead and a rounded corner. */
  const IN = 18;
  // A shape's own box: a launch's starts at its diamond (and runs on over its label); a bar's spans the bar. A bar a
  // launch sits on the end of is not the launch's, so a line can't hide inside it.
  const covers = (o: Box, x: DepShape) => {
    const cx = (x.l + x.r) / 2;
    if (o.y > x.cy || o.y + o.h < x.cy) return false;
    return x.ms ? o.x >= x.l - 4 && o.x <= cx : o.x <= x.l + 1 && o.x + o.w >= x.r - 1;
  };
  // Its own two shapes (with a launch's label) aren't in the way: it starts and ends on them.
  const boxes = (ctx.obstacles ?? []).filter((o) => !covers(o, s) && !covers(o, t)).map((o) => ({ x: o.x - pad, y: o.y - pad, w: o.w + pad * 2, h: o.h + pad * 2 }));

  const exits = sides(s).map((p) => ({ x: p.x, y: p.y, dir: p.out, cost: (s.ms ? MS_EXIT_COST : EXIT_COST)[p.side] }));
  let entries: Array<{ x: number; y: number; dir: Dir; cost: number }> = sides(t).filter((p) => !(t.ms && p.side === 'right')).map((p) => ({ x: p.x, y: p.y, dir: OPPOSITE[p.out], cost: (t.ms ? MS_ENTRY_COST : ENTRY_COST)[p.side] }));
  // Two launches a few pixels apart (one drawn at the end of its bar): meet on the slope of the lower one's corner,
  // so the line between them is straight instead of jogging.
  if (s.ms && t.ms) {
    const dx = (t.l + t.r) / 2 - (s.l + s.r) / 2;
    if (Math.abs(dx) > 0.5 && Math.abs(dx) <= (t.r - t.l) / 2 - 3) {
      const x = (s.l + s.r) / 2;
      entries.push({ x, y: t.top + Math.abs(dx), dir: 'down', cost: 1 }, { x, y: t.bottom - Math.abs(dx), dir: 'up', cost: 1 });
    }
  }
  // A side that opens straight into something else (the left corner of a launch on the end of a bar opens into the
  // bar) can't be used: the line would start or end inside it.
  const inside = (p: Pt) => boxes.some((o) => p[0] > o.x + pad && p[0] < o.x + o.w - pad && p[1] > o.y + pad && p[1] < o.y + o.h - pad);
  const opensInto = (x: number, y: number, d: Dir) => inside([x + STEP[d][0] * 6, y + STEP[d][1] * 6]);
  for (let i = exits.length - 1; i >= 0; i--) if (opensInto(exits[i]!.x, exits[i]!.y, exits[i]!.dir)) exits.splice(i, 1);
  entries = entries.filter((n) => !opensInto(n.x, n.y, OPPOSITE[n.dir]));
  if (ctx.avoid?.length) entries = entries.filter((n) => !ctx.avoid!.includes(n.dir));
  if (ctx.entry) {
    const want = ctx.entry;
    // That point, or (on a launch) the spot a few pixels beside its corner that keeps a line from a launch above straight.
    const kept = entries.filter((n) => n.dir === want.dir && (Math.abs(n.x - want.x) < 0.5 ? Math.abs(n.y - want.y) < 0.5 : t.ms && n.cost === 1));
    // None (that way in opens into something else): no route this way, so the lines choose another.
    entries = kept;
  }

  const lanes = [...new Set(ctx.lanes ?? [])];
  const isKin = (x: Drawn) => (ctx.from !== undefined && x.from === ctx.from) || (ctx.to !== undefined && x.to === ctx.to);
  const drawn = (ctx.drawn ?? []).filter((x) => !isKin(x)).map((x) => [x.a, x.b] as [Pt, Pt]);
  /** Lines from the same work, or into the same work: this one may run on top of them (one trunk that branches), never just beside. */
  const kin = (ctx.drawn ?? []).filter(isKin).map((x) => [x.a, x.b] as [Pt, Pt]);
  // Other lines already drawn: running along one (on top of it, or right beside it) makes both impossible to follow,
  // so it costs a lot; crossing one costs a little. The stretches that meet the shapes don't count.
  const tangle = (pts: Pt[]) => {
    if (!drawn.length && !kin.length) return 0;
    let cost = 0;
    // Beside a kin line (not on it): two lines a few pixels apart read as a smudge, not one trunk.
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1]!, pts[i]!];
      const horiz = Math.abs(a[1] - b[1]) < 0.5;
      for (const [c, d] of kin) {
        const dHoriz = Math.abs(c[1] - d[1]) < 0.5;
        if (horiz !== dHoriz) continue;
        const off = horiz ? Math.abs(a[1] - c[1]) : Math.abs(a[0] - c[0]);
        if (off >= 0.5 && off < 9) cost += 4 * (horiz ? span1(a[0], b[0], c[0], d[0]) : span1(a[1], b[1], c[1], d[1]));
      }
    }
    for (let i = 1; i < pts.length; i++) {
      let [a, b] = [pts[i - 1]!, pts[i]!];
      if (i === 1) a = toward(a, b, 10);
      if (i === pts.length - 1) b = toward(b, a, 10);
      for (const [c, d] of drawn) {
        const horiz = Math.abs(a[1] - b[1]) < 0.5, dHoriz = Math.abs(c[1] - d[1]) < 0.5;
        if (horiz && dHoriz && Math.abs(a[1] - c[1]) < 5) cost += 4 * span1(a[0], b[0], c[0], d[0]);
        else if (!horiz && !dHoriz && Math.abs(a[0] - c[0]) < 5) cost += 4 * span1(a[1], b[1], c[1], d[1]);
        else if (horiz !== dHoriz) {
          const [h1, h2, v1, v2] = horiz ? [a, b, c, d] : [c, d, a, b];
          const x = v1[0], y = h1[1];
          if (x > Math.min(h1[0], h2[0]) + 1 && x < Math.max(h1[0], h2[0]) - 1 && y > Math.min(v1[1], v2[1]) + 1 && y < Math.max(v1[1], v2[1]) - 1) cost += 10;
        }
      }
    }
    return cost;
  };

  const dirOf = (a: Pt, b: Pt): Dir | null => (Math.abs(a[1] - b[1]) < 0.5 ? (b[0] > a[0] ? 'right' : b[0] < a[0] ? 'left' : null) : Math.abs(a[0] - b[0]) < 0.5 ? (b[1] > a[1] ? 'down' : 'up') : null);
  const lenOf = (a: Pt, b: Pt) => Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);

  let best: { pts: Pt[]; score: number; crossings: number } | null = null;
  const consider = (raw: Pt[], e: { dir: Dir; cost: number }, n: { dir: Dir; cost: number }) => {
    const pts = corners(raw);
    if (pts.length < 2) return;
    // Leaves the way its side faces and arrives the way its side faces, with room for the arrowhead; never doubles
    // back on itself, and no middle piece too short for its two corners.
    for (let i = 1; i < pts.length; i++) {
      const d = dirOf(pts[i - 1]!, pts[i]!);
      if (!d) return;
      if (i === 1 && (d !== e.dir || lenOf(pts[0]!, pts[1]!) < MIN)) return;
      // Into a launch's top, a short drop is enough: it often sits just under the work it waits on.
      if (i === pts.length - 1 && (d !== n.dir || (pts.length > 2 && lenOf(pts[i - 1]!, pts[i]!) < (d === 'left' || d === 'right' ? IN : t.ms && d === 'down' ? 5 : 12)))) return;
      if (i > 1 && dirOf(pts[i - 2]!, pts[i - 1]!) === OPPOSITE[d]) return;
      if (i > 1 && i < pts.length - 1 && lenOf(pts[i - 1]!, pts[i]!) < 4) return;
    }
    let crossings = 0, len = 0;
    for (let i = 1; i < pts.length; i++) {
      // Where it touches its own shapes, the margin round a neighbour (a bar a launch sits on) doesn't count.
      const a = i === 1 ? toward(pts[0]!, pts[1]!, edge) : pts[i - 1]!;
      const b = i === pts.length - 1 ? toward(pts[i]!, pts[i - 1]!, edge) : pts[i]!;
      crossings += hits(a, b, boxes);
      len += lenOf(pts[i - 1]!, pts[i]!);
    }
    const score = crossings * 700 + len + (pts.length - 2) * 22 + e.cost + n.cost + tangle(pts);
    if (!best || score < best.score) best = { pts, score, crossings };
  };

  const step = (p: Pt, d: Dir, by: number): Pt => [p[0] + STEP[d][0] * by, p[1] + STEP[d][1] * by];
  const routesBetween = (wide: boolean) => {
    for (const e of exits) {
      for (const n of entries) {
        const E: Pt = [e.x, e.y], N: Pt = [n.x, n.y];
        // A little way out of its side, and a little way before the side it arrives at.
        const A = step(E, e.dir, OUT), B = step(N, OPPOSITE[n.dir], n.dir === 'left' || n.dir === 'right' ? IN : t.ms && n.dir === 'down' ? 6 : 14);
        const via = (mid: Pt[]) => consider([E, A, ...mid, B, N], e, n);
        consider([E, N], e, n);
        consider([E, [N[0], E[1]], N], e, n);
        consider([E, [E[0], N[1]], N], e, n);
        via([[B[0], A[1]]]);
        via([[A[0], B[1]]]);
        for (const ym of lanes) via([[A[0], ym], [B[0], ym]]);
        const cols = wide ? [...new Set(boxes.flatMap((o) => [o.x - 7, o.x + o.w + 7]))] : [(A[0] + B[0]) / 2];
        for (const xm of cols) via([[xm, A[1]], [xm, B[1]]]);
        // Along a kin line already drawn, so the two share a trunk and branch.
        for (const [c, d] of kin) {
          if (Math.abs(c[0] - d[0]) < 0.5) { via([[c[0], A[1]], [c[0], B[1]]]); consider([E, [c[0], E[1]], [c[0], N[1]], N], e, n); }
          else if (Math.abs(c[1] - d[1]) < 0.5) { via([[A[0], c[1]], [B[0], c[1]]]); consider([E, [E[0], c[1]], [N[0], c[1]], N], e, n); }
        }
        if (wide) {
          // Round what's in the way: into the nearest lane, along to a clear column, down it, and in.
          const down = B[1] > A[1];
          const sorted = [...lanes].sort((p, q) => p - q);
          const first = down ? sorted.find((y) => y > Math.max(A[1], s.bottom) + 2) : [...sorted].reverse().find((y) => y < Math.min(A[1], s.top) - 2);
          const last = down ? [...sorted].reverse().find((y) => y < Math.min(B[1], t.top) - 2) : sorted.find((y) => y > Math.max(B[1], t.bottom) + 2);
          if (first !== undefined && last !== undefined) for (const xm of cols) via([[A[0], first], [xm, first], [xm, last], [B[0], last]]);
        }
      }
    }
  };
  routesBetween(false);
  if (best && (best as { crossings: number }).crossings > 0) routesBetween(true);
  if (!best) return null;
  const { pts, crossings, score } = best as { pts: Pt[]; crossings: number; score: number };
  // The × to remove it sits on the middle of its longest straight piece.
  let mid = { len: -1, x: pts[0]![0], y: pts[0]![1] };
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!;
    const l = Math.hypot(bx - ax, by - ay);
    if (l > mid.len) mid = { len: l, x: (ax + bx) / 2, y: (ay + by) / 2 };
  }
  const [px, py] = pts[pts.length - 2]!, [ex, ey] = pts[pts.length - 1]!;
  const l = Math.hypot(ex - px, ey - py) || 1;
  return { d: roundedPath(pts), mid: { x: mid.x, y: mid.y }, crossings, pts, score, end: { x: ex, y: ey, dx: (ex - px) / l, dy: (ey - py) / l } };
}
