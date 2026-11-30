/**
 * Dependency lines: straight pieces at right angles with rounded corners, routed round the work on the chart.
 */

export interface Box { x: number; y: number; w: number; h: number }

/** A phase's bar or a launch's diamond, as a link sees it: its left and right ends, its middle line, top and bottom. */
export interface DepShape { ms: boolean; l: number; r: number; cy: number; top: number; bottom: number }

type Pt = [number, number];
type Dir = 'right' | 'down' | 'up';
/** Where a line may leave or arrive, which way it heads there, and how much less natural it is than the first choice. */
interface Port { x: number; y: number; dir: Dir; cost: number }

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
export function routeDep(s: DepShape, t: DepShape, ctx: { obstacles?: Box[]; lanes?: number[] } = {}): { d: string; mid: { x: number; y: number }; crossings: number } | null {
  const GAP = 8, MIN = 5, pad = 2;
  const covers = (o: Box, x: DepShape) => o.x <= x.l + 1 && o.x + o.w >= x.r - 1 && o.y <= x.top + 1 && o.y + o.h >= x.bottom - 1;
  // Its own two shapes (with a launch's label) aren't in the way: it starts and ends on them.
  const boxes = (ctx.obstacles ?? []).filter((o) => !covers(o, s) && !covers(o, t)).map((o) => ({ x: o.x - pad, y: o.y - pad, w: o.w + pad * 2, h: o.h + pad * 2 }));
  const cx = (x: DepShape) => (x.l + x.r) / 2;
  const inSpan = (x: DepShape, v: number) => (x.ms ? Math.abs(v - cx(x)) < 0.5 : v >= x.l + 6 && v <= x.r - 6);

  // Where it may leave `s` and arrive at `t`. A bar's own end and start come first; a launch uses its corners.
  const exits: Port[] = [];
  const entries: Port[] = [];
  if (s.ms) exits.push({ x: cx(s), y: s.bottom, dir: 'down', cost: 0 }, { x: cx(s), y: s.top, dir: 'up', cost: 0 });
  else {
    exits.push({ x: s.r, y: s.cy, dir: 'right', cost: 0 });
    const near = Math.max(s.l + 6, s.r - GAP);
    for (const x of new Set([near, t.ms ? cx(t) : t.l + GAP].filter((v) => v === near || inSpan(s, v)))) {
      exits.push({ x, y: s.bottom, dir: 'down', cost: 18 }, { x, y: s.top, dir: 'up', cost: 18 });
    }
  }
  if (t.ms) entries.push({ x: t.l, y: t.cy, dir: 'right', cost: 0 }, { x: cx(t), y: t.top, dir: 'down', cost: 0 }, { x: cx(t), y: t.bottom, dir: 'up', cost: 0 });
  else {
    entries.push({ x: t.l, y: t.cy, dir: 'right', cost: 0 });
    const near = Math.min(t.r - 6, t.l + GAP);
    for (const x of new Set([near, s.ms ? cx(s) : s.r - GAP].filter((v) => v === near || inSpan(t, v)))) {
      entries.push({ x, y: t.top, dir: 'down', cost: 12 }, { x, y: t.bottom, dir: 'up', cost: 12 });
    }
  }

  const lanes = [...new Set([...(ctx.lanes ?? []), (s.cy + t.cy) / 2, s.bottom + GAP, s.top - GAP, t.top - GAP, t.bottom + GAP])];
  const cols = (a: number, b: number) => [...new Set([a + GAP * 1.5, b - GAP * 1.5, (a + b) / 2])];
  const heads = (p: Pt, q: Pt, d: Dir) => (d === 'right' ? q[0] - p[0] >= MIN && Math.abs(q[1] - p[1]) < 0.5
    : d === 'down' ? q[1] - p[1] >= MIN && Math.abs(q[0] - p[0]) < 0.5
      : p[1] - q[1] >= MIN && Math.abs(q[0] - p[0]) < 0.5);

  let best: { pts: Pt[]; score: number; crossings: number } | null = null;
  const consider = (raw: Pt[], e: Port, n: Port) => {
    const pts = corners(raw);
    if (pts.length < 2) return;
    // It leaves heading the way its exit faces and arrives heading the way its entry faces: no doubling back.
    if (!heads(pts[0]!, pts[1]!, e.dir) || !heads(pts[pts.length - 2]!, pts[pts.length - 1]!, n.dir)) return;
    let crossings = 0, len = 0;
    for (let i = 1; i < pts.length; i++) {
      const piece = Math.abs(pts[i]![0] - pts[i - 1]![0]) + Math.abs(pts[i]![1] - pts[i - 1]![1]);
      // A middle piece too short for its two corners reads as a kink.
      if (i > 1 && i < pts.length - 1 && piece < 4) return;
      crossings += hits(pts[i - 1]!, pts[i]!, boxes);
      len += piece;
    }
    const score = crossings * 700 + len + (pts.length - 2) * 22 + e.cost + n.cost;
    if (!best || score < best.score) best = { pts, score, crossings };
  };

  for (const e of exits) {
    for (const n of entries) {
      const E: Pt = [e.x, e.y], N: Pt = [n.x, n.y];
      const out = e.x + GAP * 1.5, into = n.x - GAP * 1.5;
      if (e.dir === 'right' && n.dir === 'right') {
        // Along, down (or up), along: through a column between them, or round through a lane when it starts earlier.
        for (const xm of cols(e.x, n.x)) consider([E, [xm, e.y], [xm, n.y], N], e, n);
        for (const ym of lanes) consider([E, [out, e.y], [out, ym], [into, ym], [into, n.y], N], e, n);
      } else if (e.dir === 'right') {
        // Along, then down (or up) into it; or round through a lane.
        consider([E, [n.x, e.y], N], e, n);
        for (const ym of lanes) consider([E, [out, e.y], [out, ym], [n.x, ym], N], e, n);
      } else if (n.dir === 'right') {
        // Down (or up), then along into it; or through a lane, then down to it.
        consider([E, [e.x, n.y], N], e, n);
        for (const ym of lanes) consider([E, [e.x, ym], [into, ym], [into, n.y], N], e, n);
      } else {
        // Corner to corner: straight when they line up, else across through a lane.
        consider([E, N], e, n);
        for (const ym of lanes) consider([E, [e.x, ym], [n.x, ym], N], e, n);
      }
    }
  }
  // Still crossing something: try going round it, through the gaps beside what's in the way. Leave into the first
  // lane past the start, run along to a clear column, go down (or up) it to the last lane before the end, then in.
  if (best && (best as { crossings: number }).crossings > 0) {
    const yLo = Math.min(s.top, t.top), yHi = Math.max(s.bottom, t.bottom);
    const between = boxes.filter((o) => o.y < yHi && o.y + o.h > yLo);
    const xs = [...new Set(between.flatMap((o) => [o.x - 7, o.x + o.w + 7]))];
    const down = t.cy > s.cy;
    const lanesBy = [...lanes].sort((a, b) => a - b);
    for (const e of exits) {
      for (const n of entries) {
        const E: Pt = [e.x, e.y], N: Pt = [n.x, n.y];
        const first = down ? lanesBy.find((y) => y > s.bottom + 2) : [...lanesBy].reverse().find((y) => y < s.top - 2);
        const last = down ? [...lanesBy].reverse().find((y) => y < t.top - 2) : lanesBy.find((y) => y > t.bottom + 2);
        if (first === undefined || last === undefined) continue;
        const start: Pt[] = e.dir === 'right' ? [E, [e.x + GAP * 1.5, e.y], [e.x + GAP * 1.5, first]] : [E, [e.x, first]];
        const end: Pt[] = n.dir === 'right' ? [[n.x - GAP * 1.5, last], [n.x - GAP * 1.5, n.y], N] : [[n.x, last], N];
        for (const xc of xs) consider([...start, [xc, first], [xc, last], ...end], e, n);
      }
    }
  }
  if (!best) return null;
  const { pts, crossings } = best as { pts: Pt[]; crossings: number };
  // The × to remove it sits on the middle of its longest straight piece.
  let mid = { len: -1, x: pts[0]![0], y: pts[0]![1] };
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!;
    const l = Math.hypot(bx - ax, by - ay);
    if (l > mid.len) mid = { len: l, x: (ax + bx) / 2, y: (ay + by) / 2 };
  }
  return { d: roundedPath(pts), mid: { x: mid.x, y: mid.y }, crossings };
}
