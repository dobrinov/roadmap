import { describe, expect, it } from 'vitest';
import { dropLane, type LaneRow } from '../src/Chart';
import { LANE_H, ROW_H } from '../src/layout';

// Two initiatives: "a" with one line (36px high), then "b" with two lines (36 + 28).
const rows: LaneRow[] = [
  { id: 'a', title: 'A', y: 100, h: ROW_H.initiative, count: 1 },
  { id: 'b', title: 'B', y: 136, h: ROW_H.initiative + LANE_H, count: 2 },
];
const firstLine = ROW_H.initiative / 2;
const centre = (row: LaneRow, lane: number) => row.y + firstLine + lane * LANE_H;
/** Grab the bar `dy0` px below its centre, then move the pointer by `dy`. */
const drag = (home: { id: string; lane: number }, dy: number, dy0 = 0) => {
  const barY = centre(rows.find((r) => r.id === home.id)!, home.lane);
  const hit = dropLane({ y: barY + dy0 + dy, grabY: barY + dy0, barY, home, rows, firstLine, laneH: LANE_H });
  return hit && { row: hit.row.id, lane: hit.lane };
};

describe('dragging a bar up or down', () => {
  it('a sideways drag never changes the line, wherever the bar was grabbed', () => {
    // The old maths split a one-line row into two halves at the bar's centre, so any drift put it on line 2.
    for (const dy0 of [-10, -3, 0, 3, 10]) for (const dy of [-8, -1, 0, 1, 8]) expect(drag({ id: 'a', lane: 0 }, dy, dy0)).toBeNull();
    for (const dy of [-13, 13]) expect(drag({ id: 'b', lane: 1 }, dy)).toBeNull();
  });

  it('moves to a new line only once the bar leaves its own line by half a line', () => {
    expect(drag({ id: 'a', lane: 0 }, LANE_H / 2 - 1)).toBeNull();
    expect(drag({ id: 'a', lane: 0 }, LANE_H / 2 + 1)).toEqual({ row: 'a', lane: 1 });
    // There is room for the new line below the row's edge, before the next initiative takes over.
    expect(drag({ id: 'a', lane: 0 }, LANE_H - 1)).toEqual({ row: 'a', lane: 1 });
  });

  it('moves between the lines of its own initiative', () => {
    expect(drag({ id: 'b', lane: 1 }, -LANE_H)).toEqual({ row: 'b', lane: 0 });
    expect(drag({ id: 'b', lane: 0 }, LANE_H)).toEqual({ row: 'b', lane: 1 });
    expect(drag({ id: 'b', lane: 0 }, 2 * LANE_H)).toEqual({ row: 'b', lane: 2 });
  });

  it('moves into another initiative, onto a line or a new one at the bottom', () => {
    expect(drag({ id: 'a', lane: 0 }, 2 * LANE_H)).toEqual({ row: 'b', lane: 1 });
    expect(drag({ id: 'b', lane: 0 }, -13)).toBeNull();
    expect(drag({ id: 'b', lane: 0 }, -22)).toEqual({ row: 'a', lane: 1 });
    expect(drag({ id: 'b', lane: 0 }, -40)).toEqual({ row: 'a', lane: 0 });
  });

  it('follows the bar, not the pointer: grabbed near its bottom edge, it still needs half a line', () => {
    expect(drag({ id: 'a', lane: 0 }, 6, 10)).toBeNull();
    expect(drag({ id: 'a', lane: 0 }, -400)).toBeNull();
  });
});
