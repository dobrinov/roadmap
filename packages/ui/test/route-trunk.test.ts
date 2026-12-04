import { describe, expect, it } from 'vitest';
import { type DepShape, type Drawn, routeDep } from '../src/route';

// One bar feeds a phase to its right and a launch straight above its end (the screenshot case).
const src: DepShape = { ms: false, l: 0, r: 100, cy: 300, top: 289, bottom: 311 };
const beta: DepShape = { ms: false, l: 125, r: 300, cy: 240, top: 229, bottom: 251 };
const launch: DepShape = { ms: true, l: 91, r: 109, cy: 50, top: 41, bottom: 59, rightOpen: true };
const obstacles = [{ x: 0, y: 289, w: 100, h: 22 }, { x: 125, y: 229, w: 175, h: 22 }, { x: 91, y: 41, w: 18, h: 18 }, { x: 113, y: 41, w: 50, h: 18 }];

function draw(order: Array<[string, DepShape]>) {
  const drawn: Drawn[] = [];
  for (const [to, t] of order) {
    const r = routeDep(src, t, { obstacles, drawn, from: 'src', to })!;
    for (let j = 1; j < r.pts.length; j++) drawn.push({ a: r.pts[j - 1]!, b: r.pts[j]!, from: 'src', to });
  }
  return drawn;
}

/** Vertical pieces of different lines that run side by side a few pixels apart (instead of on top of each other). */
function besides(drawn: Drawn[]) {
  const v = drawn.filter((d) => Math.abs(d.a[0] - d.b[0]) < 0.5);
  const out: string[] = [];
  for (const p of v) for (const q of v) {
    if (p.to >= q.to) continue;
    const off = Math.abs(p.a[0] - q.a[0]);
    const overlap = Math.min(Math.max(p.a[1], p.b[1]), Math.max(q.a[1], q.b[1])) - Math.max(Math.min(p.a[1], p.b[1]), Math.min(q.a[1], q.b[1]));
    if (off >= 0.5 && off < 9 && overlap > 0) out.push(`${p.to}@${p.a[0]} ${q.to}@${q.a[0]}`);
  }
  return out;
}

describe('lines from the same work', () => {
  it('share one trunk instead of running side by side', () => {
    expect(besides(draw([['beta', beta], ['launch', launch]]))).toEqual([]);
    expect(besides(draw([['launch', launch], ['beta', beta]]))).toEqual([]);
  });
});
