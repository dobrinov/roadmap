import { describe, expect, it } from 'vitest';
import { addNote, assessInitiative, dateChangesSummary, goalReport, reportDateChanges, noteLine, parse, periodOf, rangeLabel, readNotes, reportPeriod, reportText, sentFor, weekEntries } from '../src';

const PLAN = `plan "Delivery"
range Aug 2026 .. Jul 2027
today 2026-12-02

phase build   "Build"   blue   solid      required
phase pilot   "Pilot"   green  solid      optional

# Every slot on time
## Driver app
build    Nov 2 .. Jan 8      app-build
## Slot engine
build    Oct 5 .. Jan 8      slot-build

# Cheaper last mile
## Electric vans
pilot    Feb 1 .. Mar 26     van-pilot

# Customer service
## Chat
build    Jan 4 .. Feb 5      chat-build

// Work log. Delete a line to take it out.
note problem  on Nov 20 2026  about electric-vans as "Electric vans"  "Lease approval stuck. Finance is away."  need "A yes from finance"  doing "Asked the CFO directly"
note problem  on Nov 18 2026  about slot-engine as "Slot engine"  "Old problem"  resolved
note delivered  on Dec 1 2026  by maya  about driver-app as "Driver app"  "Live in every store"  context "Stores asked for it all year."  source "https://slack.example/t/1" "#delivery thread"  source "https://github.example/pr/2"
note risk  on Dec 2 2026  about slot-engine as "Slot engine"  "Peak may overload it"  doing "Load test on Friday"
note decided  on Dec 2 2026  goal every-slot-on-time as "Every slot on time"  "Weekend slots stay"
note happened  on Dec 3 2026  topic "Hiring"  "Two engineers joined"
note delivered  on Dec 10 2026  about chat as "Chat"  "Next week's news"
`;
const day = (s: string) => parse(`plan "x"\ntoday ${s}\n`).today!;
const WEEK = day('2026-11-30');

describe('notes with context, sources, risks and what we are doing', () => {
  it('reads and writes doing, context and sources, and the risk kind', () => {
    const d = parse(PLAN);
    const notes = readNotes(d);
    const app = notes.find((n) => n.about === 'driver-app')!;
    expect(app.context).toBe('Stores asked for it all year.');
    expect(app.sources).toEqual([{ url: 'https://slack.example/t/1', label: '#delivery thread' }, { url: 'https://github.example/pr/2' }]);
    expect(app.text).toBe('Live in every store');
    const risk = notes.find((n) => n.kind === 'risk')!;
    expect(risk.doing).toBe('Load test on Friday');
    // Written back as it was read.
    const again = readNotes(parse(addNote(parse('plan "x"\n'), { ...app })))[0]!;
    expect(again).toMatchObject({ text: app.text, context: app.context, sources: app.sources, by: 'maya', about: 'driver-app' });
    expect(noteLine({ ...risk })).toContain('doing "Load test on Friday"');
  });
});

describe('the goal report', () => {
  const d = parse(PLAN);
  const r = goalReport(d, WEEK);

  it('has every goal of the roadmap, in order, and topics off it last', () => {
    expect(r.goals.map((g) => g.name)).toEqual(['Every slot on time', 'Cheaper last mile', 'Customer service']);
    expect(r.offRoadmap.map((g) => [g.name, g.light])).toEqual([['Hiring', null]]);
  });

  it('groups lines by initiative, with what was logged about the whole goal under Other', () => {
    const g = r.goals[0]!;
    expect(g.groups.map((x) => x.name)).toEqual(['Driver app', 'Slot engine', 'Other']);
    expect(g.groups[2]!.items.map((i) => [i.kind, i.text])).toEqual([['decided', 'Weekend slots stay']]);
    expect(g.counts).toEqual({ delivered: 1, risk: 1, decided: 1 });
  });

  it('keeps problems from earlier weeks until they are resolved', () => {
    const vans = r.goals[1]!.groups[0]!;
    expect(vans.items).toHaveLength(1);
    expect(vans.items[0]).toMatchObject({ kind: 'problem', carried: true, doing: 'Asked the CFO directly' });
    expect(r.goals[0]!.groups[1]!.items.map((i) => i.text)).toEqual(['Peak may overload it']);
  });

  it('lights each goal by its worst initiative, and says why', () => {
    expect(r.goals[1]).toMatchObject({ light: 'red', why: 'Electric vans: a problem needs help: Lease approval stuck.' });
    expect(r.goals[0]).toMatchObject({ light: 'amber', why: 'Slot engine: a risk: Peak may overload it.' });
    // Nothing logged this week, and nothing open: no light.
    expect(r.goals[2]).toMatchObject({ light: 'none', groups: [] });
  });

  it('turns green once the problems are resolved', () => {
    const fixed = parse(PLAN.replace('doing "Asked the CFO directly"', 'doing "Asked the CFO directly"  resolved'));
    expect(goalReport(fixed, WEEK).goals[1]).toMatchObject({ light: 'none' });
    expect(assessInitiative(fixed, 'driver-app', weekEntries(fixed, WEEK), WEEK)).toEqual({ status: 'on-track', reason: 'no open problems or risks' });
  });
});

describe('the report period', () => {
  it('is always a whole finished week, Monday to Sunday', () => {
    // On the Monday after, and all through that week: last week.
    for (const d of ['2026-12-07', '2026-12-09', '2026-12-13']) expect(reportPeriod(day(d))).toEqual({ week: WEEK, end: day('2026-12-06') });
    expect(rangeLabel(WEEK, day('2026-12-06'))).toBe('30 Nov – 6 Dec 2026');
    expect(periodOf(day('2026-11-23'), day('2026-12-07'))).toEqual({ week: day('2026-11-23'), end: day('2026-11-29') });
  });
  it('files a sent report under the week it reported on', () => {
    const d = parse(`${PLAN}\nsent  on Dec 7 2026\nsent  on Dec 15 2026  week Nov 23 2026\n`);
    expect(sentFor(d, WEEK)?.on).toBe(day('2026-12-07'));
    expect(sentFor(d, day('2026-11-23'))?.on).toBe(day('2026-12-15'));
    expect(sentFor(d, day('2026-12-07'))).toBeUndefined();
  });
  it('takes in what was logged up to its end', () => {
    expect(goalReport(parse(PLAN), WEEK, [], WEEK + 10).goals[2]!.groups[0]!.items[0]!.text).toBe("Next week's news");
  });
});

describe('why a goal has its light', () => {
  it('says a reason two initiatives share once', () => {
    const plan = PLAN.replace('note risk  on Dec 2 2026  about slot-engine as "Slot engine"  "Peak may overload it"', 'note problem  on Dec 2 2026  about slot-engine as "Slot engine"  "Lease approval stuck. Finance is away."  need "A yes from finance"')
      .replace('about electric-vans as "Electric vans"  "Lease', 'about driver-app as "Driver app"  "Lease');
    const g = goalReport(parse(plan), WEEK).goals[0]!;
    expect(g.light).toBe('red');
    expect(g.why).toBe('Driver app and Slot engine: a problem needs help: Lease approval stuck.');
  });
});

describe('the report as Slack text', () => {
  it('reads like a posted update: an opening, a section per goal, smaller things last, and the link', () => {
    const d = parse(PLAN);
    const t = reportText(d, goalReport(d, WEEK), { link: 'https://x/r' });
    expect(t.split('\n')[0]).toMatch(/^This week \(30 Nov – 6 Dec 2026\) was mostly \*/);
    expect(t).toContain('Needs attention:');
    expect(t).toContain(':red_circle: *CHEAPER LAST MILE*\n*Electric vans*: ');
    expect(t).toContain('*Electric vans*: :warning: Lease approval stuck. *Needs:* A yes from finance.');
    expect(t).toContain('\nDecided: Weekend slots stay.');
    expect(t).toContain('*Slot engine*: Risk: Peak may overload it.\n');
    expect(t).toContain('Other smaller things:\n• *Hiring*: ');
    expect(t.split('\n')[1]).toBe('Details: https://x/r');
  });
});

describe('date changes in the report', () => {
  const plan = `${PLAN}moved app-build  Nov 2 2026 .. Jan 8 2027  to  Nov 2 2026 .. Jan 15 2027  on Dec 1 2026
moved app-build  Nov 2 2026 .. Jan 15 2027  to  Nov 2 2026 .. Jan 29 2027  on Dec 3 2026
moved chat-build  Jan 11 2027 .. Feb 12 2027  to  Jan 4 2027 .. Feb 5 2027  on Dec 2 2026
moved slot-build  Oct 5 2026 .. Jan 1 2027  to  Oct 5 2026 .. Jan 8 2027  on Nov 20 2026
`;
  const d = parse(plan);

  it('lists the week’s changes, one a phase from first to last, slips first', () => {
    const c = reportDateChanges(d, WEEK);
    expect(c.map((x) => [x.title, x.tone, x.days, x.initiative])).toEqual([
      ['Driver app: Build', 'later', 21, 'Driver app'],
      ['Chat: Build', 'earlier', -7, 'Chat'],
    ].map(([t, ...rest]) => [expect.stringContaining(String(t).split(': ')[0]!), ...rest]));
    expect(goalReport(d, WEEK).dateChanges).toHaveLength(2);
  });

  it('sums them up, in the Slack text too', () => {
    const s = dateChangesSummary(reportDateChanges(d, WEEK));
    expect(s).toBe('2 dates changed: 1 later (3 weeks) and 1 earlier.');
    expect(reportText(d, goalReport(d, WEEK))).toContain(s);
    expect(dateChangesSummary([])).toBe('');
  });
});
