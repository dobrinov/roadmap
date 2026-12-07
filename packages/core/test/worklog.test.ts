import { describe, expect, it } from 'vitest';
import {
  addNote, addSent, dateLogStart, draftUpdate, groupItems, insertItem, logDateChanges, findDateMoves, newPersonId, parse, readNotes, readSent, readTeam,
  removeNote, setDone, setItemDates, setLead, setNote, suggestStatus, updateText, weekEntries, weekLabel, weekOf, writeTeam,
} from '../src';

const PLAN = `plan "Delivery"
range Aug 2026 .. Jul 2027
today 2026-12-02

phase build   "Build"   blue   solid      required
phase pilot   "Pilot"   green  solid      optional
phase rollout "Rollout" green  milestone  required

# Every slot on time
## Driver app with live GPS
rollout  Dec 1               driver-live   "Driver app in all stores"  fixed  done
## Slot engine rebuild
build    Oct 5 .. Jan 8      slot-build
pilot    Jan 11 .. Feb 5     slot-pilot    after slot-build

# Cheaper last mile
## Electric vans
pilot    Feb 1 .. Mar 26     van-pilot
`;
const day = (s: string) => parse(`plan "x"\ntoday ${s}\n`).today!;
const WEEK = day('2026-11-30');

describe('the team', () => {
  it('writes and reads people and roles, before the first goal', () => {
    const d = parse(PLAN);
    const t = writeTeam(d, [
      { id: 'maya', name: 'Maya Rossi', title: 'Engineering lead', role: 'Lead', photo: 'photos/maya.jpg' },
      { id: 'chris', name: 'Chris "CB" Bell', role: 'Sponsor', update: true },
    ], ['Sponsor', 'Lead', 'Compliance reviewer']);
    const d2 = parse(t);
    expect(d2.diagnostics).toEqual([]);
    expect(t.indexOf('person maya')).toBeLessThan(t.indexOf('# Every slot'));
    const team = readTeam(d2);
    expect(team.people.map((p) => [p.id, p.name, p.title, p.role, p.photo, !!p.update])).toEqual([
      ['maya', 'Maya Rossi', 'Engineering lead', 'Lead', 'photos/maya.jpg', false],
      ['chris', "Chris 'CB' Bell", undefined, 'Sponsor', undefined, true],
    ]);
    expect(team.roles).toEqual(['Sponsor', 'Lead', 'Compliance reviewer']);
    // Written again: the old lines are replaced where they were, and the default roles aren't written.
    const again = writeTeam(d2, team.people.slice(0, 1), ['Sponsor', 'Owner', 'Lead', 'Contributor', 'Stakeholder']);
    expect(readTeam(parse(again)).people.map((p) => p.id)).toEqual(['maya']);
    expect(again).not.toMatch(/^role "/m);
    expect(readTeam(parse(again)).ownRoles).toBe(false);
  });

  it('gives new people short ids', () => {
    const team = readTeam(parse(writeTeam(parse(PLAN), [{ id: 'maya', name: 'Maya Rossi' }])));
    expect(newPersonId(team, 'Tom Keller')).toBe('tom');
    expect(newPersonId(team, 'Maya Novak')).toBe('maya-novak');
  });

  it('sets who leads an initiative under its heading', () => {
    const d = parse(PLAN);
    const ini = d.initiatives.find((i) => i.title === 'Slot engine rebuild')!;
    const t = setLead(d, ini.id, 'maya');
    const d2 = parse(t);
    expect(d2.diagnostics).toEqual([]);
    expect(d2.initiatives.find((i) => i.id === ini.id)!.lead).toBe('maya');
    expect(d2.items.find((i) => i.id === 'slot-build')!.initiativeId).toBe(ini.id);
    const t2 = setLead(d2, ini.id, 'tom');
    expect(t2.match(/lead "/g)).toHaveLength(1);
    expect(parse(setLead(parse(t2), ini.id, null)).initiatives.find((i) => i.id === ini.id)!.lead).toBeUndefined();
  });
});

describe('the work log', () => {
  it('adds, edits and removes notes at the end of the file', () => {
    const d = parse(PLAN);
    const vans = d.initiatives.find((i) => i.title === 'Electric vans')!;
    let t = addNote(d, { kind: 'problem', on: day('2026-12-02'), by: 'you', about: vans.id, aboutName: vans.title, text: 'Van maker says "late Feb"', need: 'Lease approval' });
    t = addNote(parse(t), { kind: 'happened', on: day('2026-12-01'), topic: 'Operations', text: 'Release freeze confirmed' });
    let d2 = parse(t);
    expect(d2.diagnostics).toEqual([]);
    const notes = readNotes(d2);
    expect(notes.map((n) => [n.kind, n.about, n.topic, n.text, n.need, !!n.resolved])).toEqual([
      ['problem', vans.id, undefined, "Van maker says 'late Feb'", 'Lease approval', false],
      ['happened', undefined, 'Operations', 'Release freeze confirmed', undefined, false],
    ]);
    t = setNote(d2, notes[0]!.line, { ...notes[0]!, resolved: true });
    d2 = parse(t);
    expect(readNotes(d2)[0]!.resolved).toBe(true);
    expect(readNotes(parse(removeNote(d2, readNotes(d2)[1]!.line)))).toHaveLength(1);
  });

  it('keeps new work above the log', () => {
    const d = parse(addNote(parse(PLAN), { kind: 'delivered', on: day('2026-12-02'), text: 'Shipped it' }));
    expect(dateLogStart(d.lines)).toBeLessThan(d.lines.length);
    const vans = d.initiatives.find((i) => i.title === 'Electric vans')!;
    const r = insertItem(d, vans.id, { phase: 'build', start: day('2027-01-04'), end: day('2027-01-29'), after: [] });
    const lines = r.text.split('\n');
    expect(lines.findIndex((l) => l.startsWith('build'))).toBeLessThan(lines.findIndex((l) => l.startsWith('note')));
  });

  it('records a sent update', () => {
    const t = addSent(parse(PLAN), { on: day('2026-11-27'), headline: 'All good', statuses: { 'slot-engine-rebuild': 'watch' } });
    expect(readSent(parse(t))).toMatchObject([{ on: day('2026-11-27'), headline: 'All good', statuses: { 'slot-engine-rebuild': 'watch' } }]);
  });

  it('is not confused with a phase called note', () => {
    const d = parse(PLAN.replace('phase rollout', 'phase note "Note" slate solid optional\nphase rollout') + 'note Mar 1 .. Mar 5\n');
    expect(d.diagnostics).toEqual([]);
    expect(d.items.some((i) => i.phase === 'note')).toBe(true);
    expect(readNotes(d)).toEqual([]);
  });
});

describe('the weekly update', () => {
  const logged = () => {
    let t = PLAN;
    const d = parse(t);
    const slot = d.initiatives.find((i) => i.title === 'Slot engine rebuild')!;
    const vans = d.initiatives.find((i) => i.title === 'Electric vans')!;
    t = logDateChanges(t, findDateMoves(t, setItemDates(parse(t), 'slot-build', day('2026-10-05'), day('2027-01-22'))), day('2026-12-02'), { reason: 'Capacity model rework' });
    t = setItemDates(parse(t), 'slot-build', day('2026-10-05'), day('2027-01-22'));
    t = addNote(parse(t), { kind: 'delivered', on: day('2026-12-01'), by: 'maya', about: slot.id, aboutName: slot.title, text: 'Capacity model live in pilot stores' });
    t = addNote(parse(t), { kind: 'problem', on: day('2026-12-02'), about: vans.id, aboutName: vans.title, text: 'Vans late', need: 'Approve leasing two vans' });
    t = addNote(parse(t), { kind: 'happened', on: day('2026-12-01'), topic: 'Operations', text: 'Release freeze 14 Dec – 4 Jan' });
    // Last week: not in this update.
    t = addNote(parse(t), { kind: 'delivered', on: day('2026-11-27'), about: vans.id, text: 'Old news' });
    return { text: t, slot, vans };
  };

  it('finds the week and labels it', () => {
    expect(weekOf(day('2026-12-02'))).toBe(WEEK);
    expect(weekOf(WEEK)).toBe(WEEK);
    expect(weekLabel(WEEK)).toBe('30 Nov – 4 Dec 2026');
  });

  it('collects the week: notes, date moves and milestones reached', () => {
    const { text } = logged();
    const e = weekEntries(parse(text), WEEK);
    expect(e.map((x) => x.kind).sort()).toEqual(['delivered', 'happened', 'moved', 'problem', 'reached']);
    const moved = e.find((x) => x.kind === 'moved')!;
    expect(moved.move).toMatchObject({ from: 'Oct 5 – Jan 8', to: 'Oct 5 – Jan 22', tone: 'later' });
    expect(moved.text).toBe('Capacity model rework');
    expect(e.find((x) => x.kind === 'reached')!.move).toMatchObject({ what: 'Driver app in all stores', to: '1 Dec', shift: 'on the fixed date' });
  });

  it('drafts an update grouped by initiative, with statuses and asks', () => {
    const { text, slot, vans } = logged();
    const d = parse(text);
    const draft = draftUpdate(d, WEEK);
    expect(draft.sections.map((s) => s.title)).toEqual(['Driver app with live GPS', 'Slot engine rebuild', 'Electric vans', 'Also this week (not on the roadmap)']);
    // Date moves come first in their initiative.
    const entries = weekEntries(d, WEEK);
    const slotKinds = draft.sections[1]!.items.map((i) => entries.find((e) => e.key === i.key)!.kind);
    expect(slotKinds).toEqual(['moved', 'delivered']);
    expect(draft.statuses[slot.id]).toBe('watch');
    expect(draft.statuses[vans.id]).toBe('at-risk');
    expect(draft.asks.map((a) => a.text)).toEqual(['Electric vans: Approve leasing two vans']);
    expect(suggestStatus(d, d.initiatives[0]!.id, entries, WEEK)).toBe('done');
  });

  it('regroups by kind and puts all date moves together, keeping hand-written lines', () => {
    const { text } = logged();
    const d = parse(text);
    const entries = weekEntries(d, WEEK);
    const draft = draftUpdate(d, WEEK, entries);
    draft.sections[0]!.items.push({ key: 'own:1', text: 'Written by hand' });
    const items = draft.sections.flatMap((s) => s.items);
    expect(groupItems(d, items, entries, 'kind', draft.sections).map((s) => s.title)).toEqual(['Timeline and milestones', 'Delivered this week', 'Problems and risks', 'Also worth knowing']);
    const tl = groupItems(d, items, entries, 'timeline', draft.sections);
    expect(tl[0]!.title).toBe('Timeline changes');
    expect(tl[0]!.items).toHaveLength(2);
    expect(tl.flatMap((s) => s.items).some((i) => i.text === 'Written by hand')).toBe(true);
  });

  it('writes the update as text', () => {
    const { text, slot, vans } = logged();
    let d = parse(text);
    d = parse(addSent(d, { on: day('2026-11-27'), statuses: { [slot.id]: 'on-track', [vans.id]: 'at-risk' } }));
    const draft = { ...draftUpdate(d, WEEK), headline: 'Driver app is live', summary: 'One decision needed.' };
    const out = updateText(d, draft, weekEntries(d, WEEK));
    expect(out).toContain('*Delivery · Weekly update · 30 Nov – 4 Dec 2026*');
    expect(out).toContain('*Driver app is live*\nOne decision needed.');
    expect(out).toContain('*Slot engine rebuild* — WATCH (was On track)');
    expect(out).toContain('*Electric vans* — AT RISK\n');
    expect(out).toContain('• Slot engine rebuild Build: Oct 5 – Jan 8 → Oct 5 – Jan 22 (same start, ends 2 weeks later) — Capacity model rework');
    expect(out).toContain('• Driver app in all stores: reached 1 Dec, on the fixed date');
    expect(out).toContain('*Decisions and help needed*\n• Electric vans: Approve leasing two vans');
  });

  it('suggests done once everything is done', () => {
    const d = parse(setDone(parse(PLAN), 'van-pilot', true));
    const vans = d.initiatives.find((i) => i.title === 'Electric vans')!;
    expect(suggestStatus(d, vans.id, [], WEEK)).toBe('done');
  });
});

describe('a note about a whole goal', () => {
  it('reads and writes `goal <id>`, and shows under the goal’s name', async () => {
    const { addNote, readNotes, weekEntries, noteLine } = await import('../src');
    const src = 'plan "P"\ntoday 2026-12-02\nphase ga "GA" green milestone\n# Direct debit\n## BECS\nga Dec 20\n';
    const t = addNote(parse(src), { kind: 'delivered', on: parse(src).today!, text: 'All banks signed', goal: 'direct-debit', aboutName: 'Direct debit' });
    expect(t).toContain('goal direct-debit as "Direct debit"  "All banks signed"');
    const doc = parse(t);
    expect(readNotes(doc)[0]).toMatchObject({ goal: 'direct-debit', aboutName: 'Direct debit' });
    expect(weekEntries(doc, doc.today! - 2)[0]).toMatchObject({ goalId: 'direct-debit', topic: 'Direct debit', initiativeId: undefined });
    expect(noteLine({ kind: 'decided', on: doc.today!, text: 'x', goal: 'g' })).toBe('note decided  on Dec 2 2026  goal g  "x"');
  });
});

describe('who leads a goal', () => {
  it('reads and writes lead under a goal heading, apart from its initiatives’ leads', async () => {
    const { setLead } = await import('../src');
    const src = 'plan "P"\ntoday 2026-12-02\nphase ga "GA" green milestone\n# Direct debit\n> Pay by bank\n## BECS\nlead "sam"\nga Dec 20\n';
    const t = setLead(parse(src), 'goal:direct-debit', 'maya');
    expect(t).toContain('# Direct debit\n> Pay by bank\nlead "maya"\n## BECS\nlead "sam"');
    const d = parse(t);
    expect(d.diagnostics).toEqual([]);
    expect(d.visions[0]!.lead).toBe('maya');
    expect(d.initiatives[0]!.lead).toBe('sam');
    expect(setLead(d, 'goal:direct-debit', null)).toBe(src);
  });
});
