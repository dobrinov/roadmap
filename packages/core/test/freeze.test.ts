import { describe, expect, it } from 'vitest';
import { buildCompany, computeIssues, countable, parse, parseSpace } from '../src';

const HEAD = `plan "Freezes"
range Nov 2026 .. Dec 2027
today 2026-12-01
phase build "Build" blue solid required
phase ga "GA" green milestone required
`;

describe('release freezes', () => {
  it('reads a freeze for the whole plan and one for a goal', () => {
    const d = parse(`${HEAD}freeze "Holiday freeze" Dec 18 .. Jan 4\n# Shop\nfreeze "Partner blackout" Mar 22 .. Apr 2\n## A\nga Mar 29\n# Other\n## B\nga Mar 29\n`);
    expect(d.diagnostics).toEqual([]);
    expect(d.freezes.map((f) => [f.name, f.visionIds])).toEqual([['Holiday freeze', undefined], ['Partner blackout', ['shop']]]);
    expect(d.freezes[0]!.end - d.freezes[0]!.start).toBe(17);
    // Only the launch in the goal with the blackout is flagged.
    const issues = computeIssues(d).filter((i) => i.kind === 'freeze');
    expect(issues.map((i) => i.title)).toEqual(['A GA is during the Partner blackout']);
    expect(issues[0]!.detail).toMatch(/Move it to Apr 3 2027 or later, or before Mar 22 2027/);
  });

  it('flags launches inside a freeze, not work that runs through it or done launches', () => {
    const d = parse(`${HEAD}freeze "Holiday freeze" Dec 18 .. Jan 4\n# Shop\n## A\nbuild Dec 1 .. Jan 20\nga Dec 22 a-ga\nga Jan 5 a-ga2\n## B\nga Dec 20 done\n`);
    const issues = computeIssues(d).filter((i) => i.kind === 'freeze');
    expect(issues.map((i) => i.itemId)).toEqual(['a-ga']);
    expect(issues[0]!.severity).toBe('warning');
  });

  it('lets an accepted launch through, greyed out', () => {
    const d = parse(`${HEAD}freeze "Holiday freeze" Dec 18 .. Jan 4\n# Shop\n## A\nga Dec 22 a-ga accepted "CAB approved"\n`);
    const issue = computeIssues(d).find((i) => i.kind === 'freeze')!;
    expect(issue.severity).toBe('accepted');
    expect(countable([issue])).toEqual([]);
  });

  it('explains a freeze line it cannot read', () => {
    expect(parse(`${HEAD}freeze Dec 18 .. Jan 4\n`).diagnostics[0]!.message).toMatch(/needs a name in quotes/);
    expect(parse(`${HEAD}freeze "X" soon\n`).diagnostics[0]!.message).toMatch(/^freeze: Expected a date/);
  });

  it('keeps each team’s freezes to its own goals in the company view', () => {
    const team = (name: string, extra: string) => `plan "${name}"\ntoday 2026-12-01\nphase ga "GA" green milestone required\n${extra}# ${name} goal\n## ${name} work\nga Dec 22 ${name.toLowerCase()}-ga\n`;
    const space = parseSpace('space "Co"\nfreeze "Year end" Dec 30 .. Dec 31\nteam a a.roadmap\nteam b b.roadmap\nteam c c.roadmap\n');
    expect(space.freezes.map((f) => f.name)).toEqual(['Year end']);
    const co = buildCompany(space, [
      { ref: space.teams[0]!, doc: parse(team('A', 'freeze "Holiday freeze" Dec 18 .. Jan 4\nfreeze "A only" Dec 21 .. Dec 23\n')) },
      { ref: space.teams[1]!, doc: parse(team('B', 'freeze "Holiday freeze" Dec 18 .. Jan 4\n')) },
      { ref: space.teams[2]!, doc: parse(team('C', 'freeze "Holiday freeze" Dec 18 .. Jan 4\n')) },
    ]);
    expect(co.problems).toEqual([]);
    const byName = (n: string) => co.doc.freezes.filter((f) => f.name === n);
    expect(byName('Holiday freeze').map((f) => f.visionIds)).toEqual([undefined]);
    expect(byName('Year end').map((f) => f.visionIds)).toEqual([undefined]);
    expect(byName('A only').map((f) => f.visionIds)).toEqual([co.plans.find((p) => p.team === 'a')!.visionIds]);
  });
});

describe('a phase called freeze', () => {
  it('still reads its lines as phases', () => {
    const d = parse(`${HEAD}phase freeze "Freeze" slate hatched optional\n# Shop\n## A\nfreeze Dec 18 .. Jan 4 f1\nfreeze "Holiday freeze" Dec 18 .. Jan 4\n`);
    expect(d.diagnostics).toEqual([]);
    expect(d.itemById.get('f1')!.phase).toBe('freeze');
    expect(d.freezes.map((f) => f.name)).toEqual(['Holiday freeze']);
  });
});
