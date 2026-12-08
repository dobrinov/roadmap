import { describe, expect, it } from 'vitest';
import {
  dateChangeText, dateChangesText, describeDateChange, findDateMoves, findNewItems, findNewlyDone, logDateChanges, mergeDateMoves, migrateDateLog, parse, readNotes, removeDateChange, setDateChangeNote, setItemDates,
  setDone, setDoneWithBefore,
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
    expect(moved).toMatch(/note moved  on Nov 28 2026  about \S+ as "[^"]+"  phase push-build named "[^"]+"  from Nov 30 2026 \.\. Dec 18 2026  to Dec 7 2026 \.\. Jan 4 2027/);
    expect(moved).toContain('// Work log.');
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

  it('logs a reason and reads one from a trailing comment', () => {
    const t = logDateChanges(PLAN, findDateMoves(PLAN, setItemDates(parse(PLAN), 'launch', day('Jan 29 2027'), day('Jan 29 2027'))), day('Nov 28 2026'), { reason: 'Apple asked for "more" screenshots' });
    expect(t).toContain(`phase launch named "Push provisioning GA"  from Jan 15 2027  to Jan 29 2027  "Apple asked for 'more' screenshots"`);
    const d = parse(t);
    expect(d.diagnostics).toEqual([]);
    const v = describeDateChange(d, d.dateChanges[0]!);
    expect(v.reason).toBe(`Apple asked for 'more' screenshots`);
    expect(dateChangeText(v)).toBe(`Push provisioning GA: Jan 15 → Jan 29 (2 weeks later) — Apple asked for 'more' screenshots`);
    // How teams wrote reasons before: a comment at the end of the line.
    const c = parse(`${PLAN}\nmoved launch  Jan 15 2027  to  Jan 29 2027  on Nov 28 2026  // BaFin wants a second review\n`);
    expect(c.diagnostics).toEqual([]);
    expect(c.dateChanges[0]!.reason).toBe('BaFin wants a second review');
    expect(dateChangesText(c, c.dateChanges)).toContain('(2 weeks later) — BaFin wants a second review');
    // A because wins over a comment; an empty comment isn't a reason.
    expect(parse(`${PLAN}\nmoved launch  Jan 15 2027  to  Jan 29 2027  on Nov 28 2026  because "Vendor"  // note\n`).dateChanges[0]!.reason).toBe('Vendor');
    expect(parse(`${PLAN}\nmoved launch  Jan 15 2027  to  Jan 29 2027  on Nov 28 2026  //\n`).dateChanges[0]!.reason).toBeUndefined();
  });

  it('describes a change by its start and its end', () => {
    const d = parse(PLAN);
    const view = (start: string, end: string, rescope = false) => describeDateChange(d, {
      id: 'push-build', from: { start: day('Nov 30 2026'), end: day('Dec 18 2026') }, to: { start: day(start), end: day(end) }, on: day('Nov 28 2026'), line: 0, rescope,
    });
    expect(view('Dec 7 2026', 'Dec 25 2026')).toMatchObject({ shift: '1 week later', tone: 'later' });
    expect(view('Nov 23 2026', 'Dec 11 2026')).toMatchObject({ shift: '1 week earlier', tone: 'earlier' });
    // Shorter isn't good news.
    expect(view('Nov 30 2026', 'Dec 11 2026')).toMatchObject({ shift: 'Same start, ends 1 week earlier', tone: 'same' });
    expect(view('Dec 7 2026', 'Dec 18 2026')).toMatchObject({ shift: 'Same end, starts 1 week later', tone: 'same' });
    expect(view('Dec 7 2026', 'Dec 21 2026')).toMatchObject({ shift: 'Starts 1 week later, ends 3 days later', tone: 'later' });
    expect(view('Dec 3 2026', 'Dec 11 2026')).toMatchObject({ shift: 'Starts 3 days later, ends 1 week earlier', tone: 'same' });
    // A re-scope is never shown as progress.
    expect(view('Nov 23 2026', 'Dec 11 2026', true)).toMatchObject({ shift: 'Re-scoped, 1 week earlier', tone: 'same', rescope: true });
  });

  it('logs who logged it, a reason for each change, and takes a reason later', () => {
    const after = setItemDates(parse(setItemDates(parse(PLAN), 'launch', day('Jan 29 2027'), day('Jan 29 2027'))), 'push-build', day('Dec 7 2026'), day('Jan 4 2027'));
    const moves = findDateMoves(PLAN, after);
    const logged = logDateChanges(after, moves, day('Nov 28 2026'), { by: 'maya', each: { launch: { reason: 'Apple review' } } });
    const d = parse(logged);
    expect(d.diagnostics).toEqual([]);
    expect(d.dateChanges.map((c) => [c.id, c.by, c.reason]).sort()).toEqual([['launch', 'maya', 'Apple review'], ['push-build', 'maya', undefined]]);
    // Not in the notes, so it isn't counted twice.
    expect(readNotes(d)).toEqual([]);
    const pb = d.dateChanges.find((c) => c.id === 'push-build')!;
    const later = parse(setDateChangeNote(d, pb.line, { reason: 'Waiting on the bank', rescope: true }));
    expect(later.dateChanges.find((c) => c.id === 'push-build')).toMatchObject({ reason: 'Waiting on the bank', rescope: true, by: 'maya' });
  });
  it('moves old date log lines into the work log', () => {
    const old = `${PLAN}\n// Log of date changes. Delete a line to take it out.\nmoved launch  Jan 15 2027  to  Jan 29 2027  on Nov 28 2026  because "Vendor"\n`;
    const t = migrateDateLog(old);
    expect(t).not.toContain('Log of date changes');
    expect(t).toContain('// Work log.');
    const d = parse(t);
    expect(d.diagnostics).toEqual([]);
    expect(d.dateChanges).toMatchObject([{ id: 'launch', reason: 'Vendor', on: day('Nov 28 2026') }]);
    expect(d.dateChanges[0]!.legacy).toBeUndefined();
  });
  it('writes and reads the re-scope tag', () => {
    const t = logDateChanges(PLAN, findDateMoves(PLAN, setItemDates(parse(PLAN), 'push-build', day('Nov 30 2026'), day('Dec 11 2026'))), day('Nov 28 2026'), { rescope: true, reason: 'Dropped Wear OS' });
    expect(t).toContain('to Nov 30 2026 .. Dec 11 2026  rescope  "Dropped Wear OS"');
    const d = parse(t);
    expect(d.diagnostics).toEqual([]);
    expect(describeDateChange(d, d.dateChanges[0]!)).toMatchObject({ rescope: true, tone: 'same', shift: 'Re-scoped, same start, ends 1 week earlier' });
  });

  it('nets same-day moves of one phase into one entry', () => {
    const d0 = parse(PLAN);
    let t = trackDateChanges(PLAN, setItemDates(d0, 'launch', day('Jan 22 2027'), day('Jan 22 2027')), day('Nov 28 2026'));
    t = trackDateChanges(t, setItemDates(parse(t), 'launch', day('Feb 5 2027'), day('Feb 5 2027')), day('Nov 28 2026'));
    let d = parse(t);
    expect(d.dateChanges).toHaveLength(1);
    expect(d.dateChanges[0]).toMatchObject({ from: { start: day('Jan 15 2027') }, to: { start: day('Feb 5 2027') } });
    // Moved back the same day: nothing left to log.
    t = trackDateChanges(t, setItemDates(d, 'launch', day('Jan 15 2027'), day('Jan 15 2027')), day('Nov 28 2026'));
    expect(parse(t).dateChanges).toEqual([]);
    // Even when a move in between wasn't logged, the entry starts where the phase was when first logged that day.
    t = trackDateChanges(PLAN, setItemDates(d0, 'launch', day('Jan 22 2027'), day('Jan 22 2027')), day('Nov 28 2026'));
    const unlogged = setItemDates(parse(t), 'launch', day('Mar 1 2027'), day('Mar 1 2027'));
    t = trackDateChanges(unlogged, setItemDates(parse(unlogged), 'launch', day('Feb 1 2027'), day('Feb 1 2027')), day('Nov 28 2026'));
    d = parse(t);
    expect(d.dateChanges.map((c) => [c.from.start, c.to.start])).toEqual([[day('Jan 15 2027'), day('Feb 1 2027')]]);
    // A different day is a new entry.
    t = trackDateChanges(t, setItemDates(d, 'launch', day('Feb 8 2027'), day('Feb 8 2027')), day('Nov 30 2026'));
    expect(parse(t).dateChanges).toHaveLength(2);
  });

  it('keeps soft ends and tentative dates in the log', () => {
    const plan = PLAN.replace('build Nov 30 .. Dec 18  push-build', 'build Nov 30 .. ~Dec 18?  push-build');
    const t = trackDateChanges(plan, setItemDates(parse(plan), 'push-build', day('Dec 7 2026'), day('Dec 25 2026')), day('Nov 28 2026'));
    expect(t).toContain('from Nov 30 2026 .. ~Dec 18 2026?  to Dec 7 2026 .. ~Dec 25 2026?');
    const d = parse(t);
    expect(d.dateChanges[0]!.from).toMatchObject({ softEnd: true, tentative: true });
    expect(dateChangesText(d, d.dateChanges)).toContain('Nov 30 – ~Dec 18? → Dec 7 – ~Dec 25?');
  });

  it('keeps the name a phase had when it was logged', () => {
    let t = trackDateChanges(PLAN, setItemDates(parse(PLAN), 'apple', day('Dec 28 2026'), day('Jan 15 2027')), day('Nov 28 2026'));
    t = t.replace('"Apple Pay approval"  after', '"Wallet approval"  after');
    const d = parse(t);
    expect(describeDateChange(d, d.dateChanges[0]!).title).toBe('Apple Pay approval (now Wallet approval)');
    // Lines written by hand, with no name, use the current one.
    const h = parse(`${PLAN}\nmoved apple  Dec 21 2026 .. Jan 8 2027  to  Dec 28 2026 .. Jan 15 2027  on Nov 28 2026\n`);
    expect(describeDateChange(h, h.dateChanges[0]!).title).toBe('Apple Pay approval');
  });

  it('tells new phases apart from moved ones', () => {
    const added = PLAN + 'beta Jan 4 .. Jan 14  beta\n';
    expect(findNewItems(PLAN, added)).toEqual(['beta']);
    expect(findNewItems(added, setItemDates(parse(added), 'beta', day('Jan 5 2027'), day('Jan 20 2027')))).toEqual([]);
  });

  it('flags a moved line it does not understand', () => {
    const d = parse(`${PLAN}\nmoved launch  Jan 15 2027  to  Jan 29 2027  on Nov 28 2026  because\n`);
    expect(d.dateChanges).toEqual([]);
    expect(d.diagnostics[0]!.message).toContain('didn\'t understand "because"');
  });
});

describe('finding what was just marked done', () => {
  it('lists phases that were open and are done now, not ones reopened', () => {
    const done = setDone(parse(PLAN), 'push-build', true);
    expect(findNewlyDone(PLAN, done)).toEqual(['push-build']);
    expect(findNewlyDone(done, setDone(parse(done), 'push-build', false))).toEqual([]);
    expect(findNewlyDone(PLAN, PLAN)).toEqual([]);
  });

  it('lists everything marked done with what came before it', () => {
    expect(findNewlyDone(PLAN, setDoneWithBefore(parse(PLAN), 'apple')).sort()).toEqual(['apple', 'push-build']);
  });
});
