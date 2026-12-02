import { describe, expect, it } from 'vitest';
import { formatShort, parse, setItemDates } from '../src';

const HEAD = `plan "P"\ntoday 2026-12-02\nphase build "Build" blue solid required\nphase ga "GA" green milestone required\n`;
const day = (src: string, id: string) => formatShort(parse(src).itemById.get(id)!.start);

describe('milestones that happen when what they wait on is ready', () => {
  it('lands on the day its work ends, and moves when that work moves', () => {
    const src = `${HEAD}# G\n## A\nbuild Dec 7 .. Dec 18 a-build\nga when ready a-ga after a-build\n`;
    const d = parse(src);
    expect(d.diagnostics).toEqual([]);
    expect(d.itemById.get('a-ga')).toMatchObject({ ready: true, fixed: false });
    expect(day(src, 'a-ga')).toBe('Dec 18');
    const moved = setItemDates(d, 'a-build', d.itemById.get('a-build')!.start, d.itemById.get('a-build')!.end + 14);
    expect(moved).toMatch(/\nga +when ready +a-ga after a-build\n/);
    expect(day(moved, 'a-ga')).toBe('Jan 1');
  });

  it('waits for the last of several, follows a chain, keeps buffer rules and skips freezes', () => {
    const src = `${HEAD}rule buffer 1w before ga\nfreeze "Holiday" Dec 20 .. Jan 3\n# G\n## A\nbuild Dec 1 .. Dec 4 one\nbuild Dec 1 .. Dec 9 two\nga when ready gate after one two\nga when ready launch after gate\n`;
    // Dec 9 + 1 week = Dec 16; the next one waits on it: Dec 16 + 1 week = Dec 23, in the freeze, so Jan 4.
    expect(day(src, 'gate')).toBe('Dec 16');
    expect(day(src, 'launch')).toBe('Jan 4');
  });

  it('is never in the past while open, and says what it needs', () => {
    expect(day(`${HEAD}# G\n## A\nbuild Nov 1 .. Nov 10 b done\nga when ready g after b\n`, 'g')).toBe('Dec 2');
    expect(day(`${HEAD}# G\n## A\nbuild Nov 1 .. Nov 10 b done\nga when ready g after b done\n`, 'g')).toBe('Nov 10');
    const lonely = parse(`${HEAD}# G\n## A\nga when ready g\n`);
    expect(lonely.diagnostics.map((x) => x.message)).toEqual([expect.stringMatching(/^when ready needs to know what it waits on/)]);
    const bar = parse(`${HEAD}# G\n## A\nbuild when ready b\n`);
    expect(bar.diagnostics[0]!.message).toMatch(/^when ready is for milestones/);
    expect(parse(`${HEAD}# G\n## A\nbuild Dec 1 .. Dec 4 b\nga when ready g after b fixed\n`).itemById.get('g')!.fixed).toBe(false);
  });
});

describe('switching a milestone to "when ready" and back', () => {
  it('writes when ready in place of the date, and the date back when switched off', async () => {
    const { setReady, shiftItem } = await import('../src');
    const src = `${HEAD}# G\n## A\nbuild Dec 7 .. Dec 18 a-build\nga Jan 5 a-ga after a-build fixed\n`;
    const on = setReady(parse(src), 'a-ga', true);
    expect(on).toMatch(/\nga +when ready +a-ga after a-build\n/);
    expect(parse(on).itemById.get('a-ga')!.start).toBe(parse(src).itemById.get('a-build')!.end);
    const off = setReady(parse(on), 'a-ga', false);
    expect(off).toMatch(/\nga +Dec 18 +a-ga after a-build\n/);
    // Moving what it waits on leaves its line alone: it follows by itself.
    const moved = shiftItem(parse(on), 'a-build', 7).text;
    expect(moved).toMatch(/\nga +when ready +a-ga after a-build\n/);
    expect(day(moved, 'a-ga')).toBe('Dec 25');
  });
});
