import { describe, expect, it } from 'vitest';
import {
  dateChangeText, dateChangesText, describeDateChange, findDateMoves, logDateChanges, mergeDateMoves, parse, removeDateChange, setItemDates,
} from '../src';

const PLAN = 'plan "Cards"\nrange Nov 2026 .. Mar 2027\ntoday Nov 28 2026\n\n# Cards\n## Push provisioning\nbuild Nov 30 .. Dec 18  push-build\nwait Dec 21 .. Jan 8  apple  "Apple Pay approval"  after push-build\nga Jan 15  launch  after apple\n';
const day = (s: string) => parse(`plan "x"\ntoday ${s}\n`).today!;
/** An edit where the person chose to log the date changes. */
const trackDateChanges = (before: string, after: string, today?: number) => logDateChanges(after, findDateMoves(before, after), today);

describe('logging date changes', () => {
  it('logs each change as its own dated line', () => {
    const d = parse(PLAN);
    const moved = trackDateChanges(PLAN, setItemDates(d, 'push-build', day('Dec 7 2026'), day('Jan 4 2027')), day('Nov 28 2026'));
    const d2 = parse(moved);
    expect(d2.dateChanges).toHaveLength(1);
    expect(d2.dateChanges[0]).toMatchObject({ id: 'push-build', from: { start: day('Nov 30 2026'), end: day('Dec 18 2026') }, to: { start: day('Dec 7 2026'), end: day('Jan 4 2027') }, on: day('Nov 28 2026') });
    expect(moved).toContain('moved push-build  Nov 30 2026 .. Dec 18 2026  to  Dec 7 2026 .. Jan 4 2027  on Nov 28 2026');
    // Moved again later: a second entry, from where it was then.
    const again = trackDateChanges(moved, setItemDates(d2, 'push-build', day('Dec 14 2026'), day('Jan 8 2027')), day('Dec 2 2026'));
    expect(parse(again).dateChanges.map((c) => [c.from.start, c.to.start, c.on])).toEqual([
      [day('Nov 30 2026'), day('Dec 7 2026'), day('Nov 28 2026')],
      [day('Dec 7 2026'), day('Dec 14 2026'), day('Dec 2 2026')],
    ]);
  });

  it('still reads lines marked shared by an older version', () => {
    const d = parse(`${PLAN}\nmoved launch  Jan 15 2027  to  Jan 22 2027  on Nov 28 2026  shared\n`);
    expect(d.diagnostics).toEqual([]);
    expect(d.dateChanges).toHaveLength(1);
  });

  it('describes a change for people', () => {
    const moved = trackDateChanges(PLAN, setItemDates(parse(PLAN), 'launch', day('Jan 29 2027'), day('Jan 29 2027')));
    const d = parse(moved);
    const v = describeDateChange(d, d.dateChanges[0]!);
    expect(v).toMatchObject({ milestone: true, from: 'Jan 15', to: 'Jan 29', shift: '2 weeks later', days: 14 });
    expect(dateChangesText(d, d.dateChanges)).toContain('Push provisioning GA: Jan 15 → Jan 29 (2 weeks later)');
    // One change on its own, and a day's changes under a heading.
    expect(dateChangeText(v)).toBe('Push provisioning GA: Jan 15 → Jan 29 (2 weeks later)');
    expect(dateChangesText(d, d.dateChanges, 'Cards: date changes, Nov 28')).toBe('Cards: date changes, Nov 28\n\n• Push provisioning GA: Jan 15 → Jan 29 (2 weeks later)');
  });

  it('finds moved phases without writing anything, and merges moves waiting for an answer', () => {
    const added = PLAN + 'beta Jan 4 .. Jan 14  beta\n';
    // A new phase isn't a move.
    expect(findDateMoves(PLAN, added)).toEqual([]);
    const a = setItemDates(parse(added), 'beta', day('Jan 5 2027'), day('Jan 20 2027'));
    const first = findDateMoves(added, a);
    expect(first).toEqual([{ id: 'beta', from: { start: day('Jan 4 2027'), end: day('Jan 14 2027') }, to: { start: day('Jan 5 2027'), end: day('Jan 20 2027') } }]);
    expect(parse(a).dateChanges).toHaveLength(0);
    const b = setItemDates(parse(a), 'beta', day('Jan 6 2027'), day('Jan 20 2027'));
    const merged = mergeDateMoves(first, findDateMoves(a, b));
    expect(merged).toHaveLength(1);
    expect(merged[0]!.from.start).toBe(day('Jan 4 2027'));
    expect(merged[0]!.to.start).toBe(day('Jan 6 2027'));
    // Moved back before answering: nothing left to ask about.
    const c = setItemDates(parse(b), 'beta', day('Jan 4 2027'), day('Jan 14 2027'));
    expect(mergeDateMoves(merged, findDateMoves(b, c))).toEqual([]);
    expect(parse(logDateChanges(b, merged)).dateChanges.map((x) => x.id)).toEqual(['beta']);
  });

  it('gives a phase an id before recording it', () => {
    const plan = PLAN.replace('ga Jan 15  launch  after apple', 'ga Jan 15  after apple');
    const d = parse(plan);
    const ga = d.items.find((i) => i.phase === 'ga')!;
    const out = parse(trackDateChanges(plan, setItemDates(d, ga.id, day('Jan 22 2027'), day('Jan 22 2027'))));
    expect(out.diagnostics).toEqual([]);
    expect(out.dateChanges[0]!.id).toBe(out.items.find((i) => i.phase === 'ga')!.id);
  });

  it('takes a change out of the log', () => {
    let t = trackDateChanges(PLAN, setItemDates(parse(PLAN), 'push-build', day('Dec 7 2026'), day('Jan 4 2027')));
    t = trackDateChanges(t, setItemDates(parse(t), 'launch', day('Jan 22 2027'), day('Jan 22 2027')));
    expect(parse(t).dateChanges).toHaveLength(2);
    t = removeDateChange(parse(t), parse(t).dateChanges[0]!.line);
    expect(parse(t).dateChanges.map((c) => c.id)).toEqual(['launch']);
  });
});
