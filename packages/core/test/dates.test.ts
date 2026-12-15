import { describe, expect, it } from 'vitest';
import {
  type Doc, computeIssues, formatDay, formatIso, parse, parseIso, readDate, resolveYear, setInitiativeWindow, setItemDates,
  setRange, upsertDirective, windowAround,
} from '../src';

const iso = (s: string) => parseIso(s)!;
const dates = (d: Doc, id: string) => {
  const it = d.itemById.get(id)!;
  return `${formatIso(it.start)} ${formatIso(it.end)}`;
};
const warnings = (d: Doc) => d.diagnostics.filter((x) => x.severity === 'warning');

// The plans QA used to reproduce the year bugs (scratchpad/qa/y1.plan and y2.plan).
const Y1 = `plan "X"
today 2026-12-01
# G
## A
ga Jul 30 soc-report fixed
ga Oct 5 de-launch fixed`;

const Y2 = `plan "Y"
today 2026-12-01
range Dec 2026 .. Dec 2027
phase build "Build" blue solid required
phase gate "Checkpoint" indigo milestone optional anywhere
phase ga "GA" green milestone required
phase freeze "Freeze" slate hatched optional anywhere
# G
## A
build Sep 13 .. Nov 12 a
ga Nov 26 b after a
gate Dec 9 board-dec
gate Nov 22 g22
freeze Nov 22 .. Dec 3 freeze-es
build Oct 5 .. Nov 20 y done
## Later  maybe Nov .. Jan
## Multi  maybe Sep .. Nov
## Y2  maybe Oct .. Dec
## Spanish  maybe Nov .. Dec 2027`;

describe('resolveYear', () => {
  const win = { start: iso('2026-12-01'), end: iso('2027-12-31') };

  it('puts a yearless date the first time it comes round inside the window', () => {
    expect(resolveYear(10, 26, win)).toBe(2027); // Nov 26: only Nov 2027 is inside
    expect(resolveYear(11, 9, win)).toBe(2026); // Dec 9: both Decembers are inside, the first wins
    expect(resolveYear(0, 18, win)).toBe(2027);
  });

  it('treats a whole month as inside when any of it is', () => {
    expect(resolveYear(11, undefined, win)).toBe(2026);
    expect(resolveYear(10, undefined, win)).toBe(2027);
  });

  it('takes the nearest occurrence when the window never reaches the date', () => {
    expect(resolveYear(0, 15, { start: iso('2027-03-01'), end: iso('2027-09-30') })).toBe(2027);
    expect(resolveYear(10, 15, { start: iso('2027-03-01'), end: iso('2027-09-30') })).toBe(2027);
    // Exactly as far either side: the earlier one.
    expect(resolveYear(11, 15, { start: iso('2027-03-01'), end: iso('2027-09-30') })).toBe(2026);
    expect(resolveYear(1, 1, { start: iso('2027-06-01'), end: iso('2027-12-31') })).toBe(2028);
  });

  it('without a range, uses three months before today to nine months after', () => {
    const w = windowAround(iso('2026-12-01'));
    expect(formatIso(w.start)).toBe('2026-09-01');
    expect(formatIso(w.end)).toBe('2027-08-31');
  });
});

describe('year inference in a plan', () => {
  const y2 = parse(Y2);

  it('places single dates inside the range', () => {
    expect(dates(y2, 'b')).toBe('2027-11-26 2027-11-26');
    expect(dates(y2, 'g22')).toBe('2027-11-22 2027-11-22');
    expect(dates(y2, 'board-dec')).toBe('2026-12-09 2026-12-09');
  });

  it('places a range end relative to its start, and agrees with single dates', () => {
    expect(dates(y2, 'a')).toBe('2027-09-13 2027-11-12');
    expect(dates(y2, 'freeze-es')).toBe('2027-11-22 2027-12-03');
    // ga Nov 26 waits on a build ending Nov 12: the same year, so no clash.
    expect(computeIssues(y2).filter((i) => i.kind === 'dependency')).toEqual([]);
  });

  it('crosses the new year when the end month comes before the start month', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Dec 2027\n# V\n## I\nbuild Dec 10 .. Jan 20 x');
    expect(dates(d, 'x')).toBe('2027-12-10 2028-01-20');
  });

  it('places a yearless start just before a written end year', () => {
    const d = parse('plan "A"\ntoday 2026-12-01\n# V\n## I\nbuild Sep 13 .. Nov 12 2028 x');
    expect(dates(d, 'x')).toBe('2028-09-13 2028-11-12');
  });

  it('resolves maybe windows the same way', () => {
    const maybe = (title: string) => {
      const m = y2.initiatives.find((i) => i.title === title)!.maybe!;
      return `${formatIso(m.start!)} ${formatIso(m.end!)}`;
    };
    expect(maybe('Later')).toBe('2027-11-01 2028-01-31');
    expect(maybe('Multi')).toBe('2027-09-01 2027-11-30');
    expect(maybe('Y2')).toBe('2027-10-01 2027-12-31');
    expect(maybe('Spanish')).toBe('2027-11-01 2027-12-31'); // two months, not fourteen
  });

  it('without a range, a December plan reads "Jul 30" as next July and "Oct 5" as the one just gone', () => {
    const y1 = parse(Y1);
    expect(dates(y1, 'soc-report')).toBe('2027-07-30 2027-07-30');
    expect(dates(y1, 'de-launch')).toBe('2026-10-05 2026-10-05');
  });

  it('still reads range lines that older versions wrote with quotes', () => {
    const d = parse('plan "A"\nrange "Dec 2026 .. Jan 2027"');
    expect(d.diagnostics).toEqual([]);
    expect(d.range).toEqual({ start: iso('2026-12-01'), end: iso('2027-01-31') });
  });
});

describe('date warnings', () => {
  it('warns about work marked done that starts in the future', () => {
    const d = parse(Y2);
    const w = warnings(d);
    expect(w.map((x) => x.line)).toEqual([d.itemById.get('y')!.line]);
    expect(w[0]!.message).toBe('Marked done, but it starts Oct 5 2027, after today (Dec 1). Is the year right?');
  });

  it('warns about work outside the range, wholly or in part', () => {
    const d = parse('plan "A"\ntoday 2026-12-01\nrange Dec 2026 .. Dec 2027\n# V\n## I\nbuild Sep 1 2026 .. Nov 30 2026 x\nbuild Nov 20 2026 .. Dec 20 2026 y\nbuild Jan 4 .. Jan 20 z');
    const w = warnings(d);
    expect(w.map((x) => x.line)).toEqual([5, 6]);
    expect(w[0]!.message).toMatch(/^Sep 1, 2026 – Nov 30, 2026 is outside the plan's dates \(Dec 2026 – Dec 2027\), so it doesn't show on the chart/);
    expect(w[1]!.message).toMatch(/runs past the plan's dates/);
  });

  it('warns about a heading timeframe or maybe window that is wholly outside the range', () => {
    const d = parse('plan "A"\nrange Dec 2026 .. Dec 2027\n# V\n## Old  maybe Jan 2026 .. Mar 2026\n## Edge  maybe Nov .. Jan');
    expect(warnings(d).map((x) => x.line)).toEqual([3]);
  });

  it('warns, and keeps the line, when an end comes before its start', () => {
    const d = parse('plan "A"\n# V\n## I\nbuild Nov 9 2027 .. Nov 2 2026 x\nbuild Nov 9 .. Nov 2 y');
    expect(d.diagnostics.map((x) => [x.line, x.severity])).toEqual([[3, 'warning'], [4, 'warning']]);
    expect(d.diagnostics[0]!.message).toMatch(/^The end \(Nov 2, 2026\) is before the start \(Nov 9, 2027\)/);
    const x = d.itemById.get('x')!;
    expect(x.end).toBe(x.start);
    expect(d.itemById.has('y')).toBe(true);
  });

  it('leaves the warnings out of the company view, which already shows each team\'s', () => {
    expect(parse(Y2, { dateWarnings: false }).diagnostics).toEqual([]);
  });

  it('names the year in messages when it is not this year', () => {
    const d = parse('plan "A"\ntoday 2026-12-01\nrange Dec 2026 .. Dec 2027\n# V\n## I\nbuild Sep 13 .. Nov 30 a\nga Nov 26 b after a');
    const dep = computeIssues(d).find((i) => i.kind === 'dependency')!;
    expect(dep.detail).toContain('Is on Nov 26 2027');
    expect(dep.detail).toContain('ends Nov 30 2027');
    expect(formatDay(iso('2026-12-09'), iso('2026-12-01'))).toBe('Dec 9');
  });
});

describe('date fields', () => {
  const d = parse('plan "A"\ntoday 2026-12-01\nrange Dec 2026 .. Dec 2027\n# V\n## I\nbuild Mar 1 .. Apr 23 b');

  it('place a typed date where the file would, not relative to the field\'s old value', () => {
    expect(formatIso(readDate(d.yearWindow, 'Jan 18')!)).toBe('2027-01-18');
    expect(formatIso(readDate(d.yearWindow, 'Apr 12')!)).toBe('2027-04-12');
    expect(formatIso(readDate(d.yearWindow, 'Sep 1')!)).toBe('2027-09-01'); // an empty timeframe field
    expect(formatIso(readDate(d.yearWindow, 'Dec 11 2028')!)).toBe('2028-12-11');
    expect(formatIso(readDate(d.yearWindow, '2027-02-03')!)).toBe('2027-02-03');
  });

  it('place an end on or after its start', () => {
    expect(formatIso(readDate(d.yearWindow, 'May 21', iso('2027-04-12'))!)).toBe('2027-05-21');
    expect(formatIso(readDate(d.yearWindow, 'Jan 10', iso('2027-12-20'))!)).toBe('2028-01-10');
    expect(formatIso(readDate(d.yearWindow, 'Nov', iso('2027-09-01'))!)).toBe('2027-11-30');
  });

  it('refuse what they can only half read, instead of guessing', () => {
    expect(readDate(d.yearWindow, 'Mar 25~')).toBeNull();
    expect(readDate(d.yearWindow, 'soon')).toBeNull();
    expect(formatIso(readDate(d.yearWindow, 'Mar 1 .. Apr 2')!)).toBe('2027-03-01');
  });

  it('write the year when the file would otherwise read another one', () => {
    const t = setItemDates(d, 'b', iso('2027-01-18'), iso('2027-04-23'));
    expect(t).toContain('build Jan 18 .. Apr 23 b');
    const t2 = setItemDates(d, 'b', iso('2028-01-18'), iso('2028-02-26'));
    expect(t2).toContain('build Jan 18 .. Feb 26 2028 b');
    expect(dates(parse(t2), 'b')).toBe('2028-01-18 2028-02-26');
    const t3 = setItemDates(d, 'b', iso('2027-12-20'), iso('2028-01-10'));
    expect(t3).toContain('build Dec 20 .. Jan 10 2028 b');
  });

  it('read back exactly what they wrote, for any pair of days', () => {
    for (const text of ['plan "A"\ntoday 2026-12-01\nrange Dec 2026 .. Dec 2027', 'plan "A"\ntoday 2026-12-01', 'plan "A"\nrange Mar 2027 .. Sep 2027']) {
      const base = parse(`${text}\n# V\n## I\nbuild Mar 1 .. Apr 23 b`);
      for (let s = iso('2026-06-01'); s < iso('2028-06-01'); s += 23) {
        for (const len of [0, 13, 40, 200, 380]) {
          const back = parse(setItemDates(base, 'b', s, s + len));
          expect(dates(back, 'b')).toBe(`${formatIso(s)} ${formatIso(s + len)}`);
        }
      }
    }
  });

  it('write timeframes that read back the same', () => {
    const t = setInitiativeWindow(d, 'i', { start: iso('2027-11-15'), end: iso('2028-02-01') });
    const w = parse(t).initiatives[0]!.window!;
    expect([formatIso(w.start), formatIso(w.end)]).toEqual(['2027-11-15', '2028-02-01']);
  });
});

describe('Customise › Timeline', () => {
  const plan = `plan "Web"
today 2026-12-01
range Dec 2026 .. Dec 2027
brand name "Acme Web"
# V
## I
build Dec 7 .. Dec 18 x done
beta Sep 13 .. Nov 12 y
ga Nov 26 z
## Later  maybe Nov .. Jan
## Gift cards  Dec 1 .. Dec 20`;
  const d = parse(plan);
  const all = (doc: Doc) => doc.items.map((it) => `${it.id} ${formatIso(it.start)} ${formatIso(it.end)}`);
  const heads = (doc: Doc) => doc.initiatives.map((i) => {
    const w = i.window ?? (i.maybe?.start !== undefined ? { start: i.maybe.start, end: i.maybe.end! } : undefined);
    return w ? `${formatIso(w.start)} ${formatIso(w.end)}` : '';
  });

  it('writes a range line the parser reads, without quotes', () => {
    const t = setRange(d, { start: iso('2026-12-01'), end: iso('2027-01-01') });
    expect(t.split('\n')).toContain('range Dec 2026 .. Jan 2027');
    const back = parse(t);
    expect(back.diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
    expect(back.range).toEqual({ start: iso('2026-12-01'), end: iso('2027-01-31') });
  });

  it('never moves work when the range narrows, widens or goes', () => {
    for (const r of [
      { start: iso('2027-03-01'), end: iso('2027-09-01') },
      { start: iso('2027-06-01'), end: iso('2028-05-01') },
      { start: iso('2025-12-01'), end: iso('2026-12-01') },
      null,
    ]) {
      const back = parse(setRange(d, r));
      expect(all(back)).toEqual(all(d));
      expect(heads(back)).toEqual(heads(d));
    }
  });

  it('writes years only into the lines that need them', () => {
    const t = setRange(d, { start: iso('2027-03-01'), end: iso('2027-09-01') });
    const lines = t.split('\n');
    expect(lines).toContain('build Dec 7 .. Dec 18 2026 x done');
    expect(lines).toContain('ga Nov 26 z');
    expect(lines).toContain('## Later  maybe Nov .. Jan');
  });

  it('keeps quoting names but not dates in the header', () => {
    expect(upsertDirective('plan "A"', ['range'], 'Dec 2026 .. Mar 2028')).toBe('plan "A"\nrange Dec 2026 .. Mar 2028');
    expect(upsertDirective('plan "A"', ['brand', 'name'], 'Acme Web')).toBe('plan "A"\nbrand name "Acme Web"');
  });
});

describe('a length that is a range (6 to 8 weeks)', () => {
  const PLAN = (when: string) => `plan "x"\ntoday 2026-12-15\n\n# Cards\n\n## Employee cards\nwait   ${when}   apple  "Apple Pay approval"  by Apple\nbeta   Jan 18 .. Feb 23   beta-ca  "Beta CA"  after apple\nbeta   Mar 1 .. Mar 20   beta-uk  "Beta UK"  after apple\n`;
  const latest = (d: Doc) => formatIso(d.itemById.get('apple')!.latest!);

  it('reads a length or a date as the latest end, after the likely one', () => {
    const u = parse(PLAN('Dec 19 +6w..8w'));
    expect(dates(u, 'apple')).toBe('2026-12-19 2027-01-29');
    expect(formatIso(u.itemById.get('apple')!.latest!)).toBe('2027-02-12');
    expect(warnings(u)).toEqual([]);
    const a = parse(PLAN('Dec 19 +6w ~+8w'));
    expect(dates(a, 'apple')).toBe('2026-12-19 2027-01-29');
    expect(latest(a)).toBe('2027-02-12');
    const b = parse(PLAN('Dec 19 .. Jan 30 ~Feb 13'));
    expect(dates(b, 'apple')).toBe('2026-12-19 2027-01-30');
    expect(latest(b)).toBe('2027-02-13');
    expect(b.itemById.get('apple')!.label).toBe('Apple Pay approval');
    expect(warnings(b)).toEqual([]);
    // A latest end before the likely one is left out, with a warning.
    const c = parse(PLAN('Dec 19 .. Jan 30 ~Jan 10'));
    expect(c.itemById.get('apple')!.latest).toBeUndefined();
    expect(warnings(c).length).toBe(1);
  });

  it('keeps the range when the bar moves', () => {
    const a = parse(PLAN('Dec 19 +6w..8w'));
    const moved = parse(setItemDates(a, 'apple', iso('2027-01-02'), iso('2027-02-12')));
    expect(moved.lines.find((l) => l.includes('apple'))).toContain('Jan 2 +6w..8w');
    const b = parse(PLAN('Dec 19 .. Jan 30 ~Feb 13'));
    const later = parse(setItemDates(b, 'apple', iso('2026-12-26'), iso('2027-02-06')));
    expect(later.lines.find((l) => l.includes('apple'))).toContain('Dec 26 .. Feb 6 ~Feb 20');
  });

  it('puts what needs it sooner than usual at risk, what starts in the usual window to watch, and only what starts before it in error', () => {
    const deps = (when: string) => computeIssues(parse(PLAN(when))).filter((i) => i.kind === 'dependency');
    // Beta CA starts 18 Jan, 4 weeks in: before the usual 6 to 8 weeks, so at risk, not wrong.
    const soon = deps('Dec 19 +6w..8w');
    expect(soon.map((i) => [i.itemId, i.severity, !!i.atRisk])).toEqual([['beta-ca', 'warning', true]]);
    expect(soon[0]!.title).toBe('Beta CA needs Apple Pay approval by Jan 17 2027, sooner than usual');
    expect(soon[0]!.detail).toContain('usually takes 6 to 8 weeks');
    // Inside the window: to watch.
    const may = deps('Dec 19 .. Jan 15 ~Feb 13');
    expect(may.map((i) => [i.itemId, i.severity, !!i.atRisk])).toEqual([['beta-ca', 'warning', false]]);
    // Starting before it even starts can't work.
    expect(deps('Jan 20 +6w..8w').filter((i) => i.itemId === 'beta-ca').map((i) => i.severity)).toEqual(['error']);
  });
});
