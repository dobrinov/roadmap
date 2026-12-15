import { describe, expect, it } from 'vitest';
import { headingFlags, insertLane, moveLane, parse, removeLane, setLanes } from '../src';

const SRC = 'plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 29  a\nbeta Feb 1 .. Feb 26  b\nbuild Jan 11 .. Jan 22  c  lane 2\n';
const lanes = (text: string) => Object.fromEntries(parse(text).items.map((i) => [i.label ?? i.id, i.lane]));

describe('lines by hand', () => {
  it('reads and writes a line count on the heading, with or without a layout', () => {
    expect(headingFlags('NZ  lanes 3')).toMatchObject({ base: 'NZ', laneCount: 3 });
    expect(headingFlags('NZ  lanes one 3')).toMatchObject({ base: 'NZ', lanes: 'one', laneCount: 3 });
    expect(headingFlags('NZ  lanes split')).toMatchObject({ base: 'NZ', lanes: 'split' });
    expect(headingFlags('Top 10 lanes')).toMatchObject({ base: 'Top 10 lanes' });
    // Changing the layout keeps the count.
    const d = parse(SRC.replace('## I', '## I  lanes 3'));
    expect(setLanes(d, d.initiatives[0]!.id, 'one')).toContain('## I  lanes one 3');
  });

  it('adds a line anywhere, pinning everything where it is drawn and moving what is below down', () => {
    const d = parse(SRC);
    const placed = new Map([['a', 0], ['b', 0], ['c', 1]]);
    const top = insertLane(d, d.initiatives[0]!.id, 0, placed, 2);
    expect(top).toContain('## I  lanes 3');
    expect(lanes(top)).toEqual({ a: 2, b: 2, c: 3 });
    const mid = insertLane(d, d.initiatives[0]!.id, 1, placed, 2);
    expect(lanes(mid)).toEqual({ a: 1, b: 1, c: 3 });
    expect(parse(mid).initiatives[0]!.laneCount).toBe(3);
  });

  it('removes only an empty line, moving the lines below it up', () => {
    const d = parse(SRC);
    const placed = new Map([['a', 0], ['b', 0], ['c', 2]]);
    const out = removeLane(d, d.initiatives[0]!.id, 1, placed, 3);
    expect(lanes(out)).toEqual({ a: 1, b: 1, c: 2 });
    expect(out).toContain("## I  lanes 2");
    expect(() => removeLane(d, d.initiatives[0]!.id, 0, placed, 3)).toThrow(/empty/);
  });
});

describe('moving a line within an initiative', () => {
  it('takes everything on it along, and the lines between make room', () => {
    const d = parse(`plan "x"\ntoday 2026-12-15\n\n# Cards\n\n## Employee cards  lanes 3\nbuild  Jan 1 .. Jan 5  a  lane 1\nbuild  Jan 1 .. Jan 5  b  lane 2\nbuild  Jan 1 .. Jan 5  c  lane 3\n`);
    const placed = new Map([['a', 0], ['b', 1], ['c', 2]]);
    const down = parse(moveLane(d, 'employee-cards', 0, 2, placed, 3));
    expect(['a', 'b', 'c'].map((id) => down.itemById.get(id)!.lane)).toEqual([3, 1, 2]);
    const up = parse(moveLane(d, 'employee-cards', 2, 0, placed, 3));
    expect(['a', 'b', 'c'].map((id) => up.itemById.get(id)!.lane)).toEqual([2, 3, 1]);
    expect(moveLane(d, 'employee-cards', 1, 1, placed, 3)).toBe(d.text);
  });
});
