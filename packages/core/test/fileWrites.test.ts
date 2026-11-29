import { describe, expect, it } from 'vitest';
import {
  addDependency, addInitiative, addPhase, addVision, dateLogStart, dayFromYMD, insertItem, linkClash, moveItem, parse, setItemDates,
  setItemLabel, setItemLane, setPhase, whatWaitsOn,
} from '../src';
import { layOut, sharedColumns, itemCells } from '../src/align';

const PLAN = `plan "Onboarding"
today 2026-11-27

process "Build → Launch"
phase build   "Build"   blue   solid     required
phase beta    "Beta"    teal   solid     optional
phase ga      "GA"      green  milestone required
rule buffer 2w before ga

# Open accounts

## Germany onboarding Handelsregister
build  Sep 1 .. Oct 9      de-build    "Registry lookup"
beta   Oct 12 .. Nov 20    de-beta     after de-build
ga     Dec 1               de-ga       after de-beta  fixed

## Partner launch in the UK
build  Sep 14 .. Oct 30    uk-build
ga     Nov 30              uk-ga       after uk-build

// Log of date changes. Delete a line to take it out.
moved de-beta  Oct 5 2026 .. Nov 13 2026  to  Oct 12 2026 .. Nov 20 2026  on Nov 2 2026
`;

const doc = parse(PLAN);
const clean = (t: string) => expect(parse(t).diagnostics).toEqual([]);
const lineOf = (t: string, id: string) => { const d = parse(t); return d.lines[d.itemById.get(id)!.line]!; };

describe('UI writes keep the file’s columns', () => {
  it('renaming keeps the id and label columns', () => {
    const t = setItemLabel(doc, 'de-beta', 'Pilot');
    clean(t);
    expect(lineOf(t, 'de-beta')).toBe('beta   Oct 12 .. Nov 20    de-beta     "Pilot"  after de-build');
    // Every other line is untouched.
    expect(t.split('\n').filter((l, i) => l !== PLAN.split('\n')[i])).toHaveLength(1);
  });

  it('a lane pin keeps the columns', () => {
    const t = setItemLane(doc, 'de-beta', 2);
    expect(lineOf(t, 'de-beta')).toBe('beta   Oct 12 .. Nov 20    de-beta     lane 2  after de-build');
    // With one other line, only its phase, date and id columns are followed: further along, a match would be chance.
    expect(lineOf(setItemLane(doc, 'uk-build', 2), 'uk-build')).toBe('build  Sep 14 .. Oct 30    uk-build  lane 2');
  });

  it('a date that needs a year absorbs the padding, so the id stays in its column', () => {
    const t = setItemDates(doc, 'de-build', dayFromYMD(2026, 8, 1), dayFromYMD(2026, 9, 2));
    expect(lineOf(t, 'de-build')).toBe('build  Sep 1 .. Oct 2      de-build    "Registry lookup"');
    // Too long for the column: two spaces, never one.
    const long = setItemDates(doc, 'de-build', dayFromYMD(2027, 8, 1), dayFromYMD(2027, 9, 2));
    expect(lineOf(long, 'de-build')).toMatch(/^build {2}Sep 1 \.\. Oct 2 2027 {2}de-build/);
  });

  it('a new phase lines up with its initiative', () => {
    const r = insertItem(doc, 'partner-launch-in-the-uk', { phase: 'beta', start: dayFromYMD(2026, 10, 2), end: dayFromYMD(2026, 10, 20) });
    clean(r.text);
    expect(lineOf(r.text, r.id)).toBe(`beta   Nov 2 .. Nov 20     ${r.id}`);
  });

  it('a renamed or new process phase lines up with the other phase lines', () => {
    const t = setPhase(doc, 'beta', { color: 'violet' });
    expect(t).toContain('phase beta    "Beta"    violet solid     optional');
    const a = addPhase(doc, { name: 'QA', color: 'slate' });
    expect(a.text).toContain('phase qa      "QA"      slate  solid     optional');
  });

  it('only follows columns the neighbours agree on', () => {
    const ragged = ['build  Sep 1 .. Oct 9  a  "One"', 'build  Sep 14 .. Oct 30   bb'];
    const cells = ragged.map((l) => itemCells(l, [7, l.indexOf('  ', 7)]));
    // Both put the dates at 7; the ids don't agree, so nothing after the dates is padded.
    expect(sharedColumns(cells)).toEqual([undefined, 7]);
    const line = 'build Sep 2 .. Oct 1  c';
    expect(layOut(line, itemCells(line, [6, 21]), [undefined, 7])).toBe('build  Sep 2 .. Oct 1  c');
  });

  it('never changes quoted text', () => {
    const d = parse(PLAN.replace('"Registry lookup"', '"Registry  lookup"'));
    expect(lineOf(setItemLane(d, 'de-build', 2), 'de-build')).toContain('"Registry  lookup"');
  });
});

describe('new work goes before the date log', () => {
  it('finds the log at the end of the file', () => {
    expect(doc.lines[dateLogStart(doc.lines)]).toMatch(/^\/\/ Log of date changes/);
    expect(dateLogStart(['# A', 'moved x  Jan 1 2026  to  Jan 2 2026  on Jan 1 2026', '## B'])).toBe(3);
  });

  it('adds an initiative to the last goal above the log', () => {
    const r = addInitiative(doc, 'open-accounts', 'Spain');
    clean(r.text);
    const d = parse(r.text);
    const log = dateLogStart(d.lines);
    expect(r.line).toBeLessThan(log);
    expect(d.lines.slice(log)).toEqual(PLAN.split('\n').slice(dateLogStart(doc.lines)));
    expect(d.initiatives.find((i) => i.title === 'Spain')!.visionId).toBe('open-accounts');
  });

  it('adds a goal above the log', () => {
    const r = addVision(doc, 'Grow');
    clean(r.text);
    const d = parse(r.text);
    expect(r.line).toBeLessThan(dateLogStart(d.lines));
    expect(d.lines[r.line]).toBe('# Grow');
    expect(d.lines[dateLogStart(d.lines) - 1]).toBe('');
  });

  it('moves a phase to the end of the last initiative above the log', () => {
    const r = moveItem(doc, 'de-build', 'partner-launch-in-the-uk');
    clean(r.text);
    const d = parse(r.text);
    expect(d.itemById.get('de-build')!.line).toBeLessThan(dateLogStart(d.lines));
    expect(d.itemById.get('de-build')!.initiativeId).toBe('partner-launch-in-the-uk');
  });
});

describe('new phases', () => {
  it('go in date order within their initiative', () => {
    const r = insertItem(doc, 'germany-onboarding-handelsregister', { phase: 'beta', start: dayFromYMD(2026, 9, 1), end: dayFromYMD(2026, 9, 9) });
    const ids = parse(r.text).initiatives[0]!.items.map((i) => i.id);
    expect(ids).toEqual(['de-build', r.id, 'de-beta', 'de-ga']);
  });

  it('get a short id: the phase and the word that tells the initiative apart', () => {
    const r = insertItem(doc, 'germany-onboarding-handelsregister', { phase: 'build', start: dayFromYMD(2027, 0, 4), end: dayFromYMD(2027, 0, 29) });
    expect(r.id).toBe('build-handelsregister');
    const again = insertItem(parse(r.text), 'germany-onboarding-handelsregister', { phase: 'build', start: dayFromYMD(2027, 1, 1), end: dayFromYMD(2027, 1, 20) });
    expect(again.id).toBe('build-handelsregister-2');
    // "launch" says nothing next to a launch phase; "partner" is the longest word left.
    const uk = parse(PLAN.replace('phase ga      "GA" ', 'phase ga      "Launch" '));
    expect(insertItem(uk, 'partner-launch-in-the-uk', { phase: 'beta', start: dayFromYMD(2026, 10, 2), end: dayFromYMD(2026, 10, 20) }).id).toBe('beta-partner');
  });

  it('a linked phase without an id gets a short one too', () => {
    const d = parse(PLAN.replace('uk-build\n', '\n').replace('after uk-build', ''));
    const t = addDependency(d, 'uk-ga', d.items.find((i) => i.phase === 'build' && i.initiativeId === 'partner-launch-in-the-uk')!.id, { push: false });
    expect(parse(t).itemById.get('uk-ga')!.after).toEqual(['build-partner']);
  });
});

describe('process phase ids follow their names until work uses them', () => {
  it('renames a new phase’s id with its name', () => {
    const a = addPhase(doc, { name: 'New phase', color: 'slate' });
    expect(a.id).toBe('new-phase');
    const t = setPhase(parse(a.text), 'new-phase', { name: 'Design QA' });
    clean(t);
    expect(parse(t).phaseById.get('design-qa')!.name).toBe('Design QA');
    expect(parse(t).phaseById.has('new-phase')).toBe(false);
  });

  it('keeps the id of a phase in use, and renames it in the buffer rule when unused', () => {
    expect(parse(setPhase(doc, 'build', { name: 'Make' })).phaseById.get('build')!.name).toBe('Make');
    const unused = parse(PLAN.replace(/\nga .*fixed/, '').replace(/\nga .*uk-build/, ''));
    const t = setPhase(unused, 'ga', { name: 'Launch' });
    clean(t);
    expect(parse(t).rules[0]).toMatchObject({ phase: 'launch' });
  });
});

describe('deleting and linking', () => {
  it('names what waits on a phase, here and in other teams', () => {
    const other = parse('plan "Growth"\n\n# G\n## Promo\nbuild Jan 4 .. Jan 29  promo  after onboarding:de-ga\n');
    expect(whatWaitsOn(doc, 'de-beta')).toEqual([{ title: 'Germany onboarding Handelsregister GA' }]);
    expect(whatWaitsOn(doc, 'de-ga', [{ team: 'growth', name: 'Growth', doc: other }], 'onboarding')).toEqual([{ title: 'Promo Build', team: 'Growth' }]);
    expect(whatWaitsOn(doc, 'uk-ga')).toEqual([]);
  });

  it('says how far a new link would clash', () => {
    // Milestone after milestone: the same day is fine, as in Plan health.
    expect(linkClash(doc, 'uk-ga', 'de-ga')).toBe(1);
    expect(linkClash(doc, 'de-ga', 'uk-build')).toBe(0);
  });
});
