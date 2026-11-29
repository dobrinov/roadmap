import { describe, expect, it } from 'vitest';
import {
  buildCompany, computeIssues, countable, headingFlags, parse, parseSpace, renameInitiative, setBlocked, setInitiativeWindow,
  setItemLabel, setLanes, sortIssues, type Issue,
} from '../src';

const HEAD = `plan "Health"
range Nov 2026 .. Dec 2027
today 2026-12-01
phase build "Build" blue solid required
phase gate "Checkpoint" slate milestone optional
phase ga "GA" green milestone required
`;
const plan = (body: string) => parse(`${HEAD}# Goal\n${body}`);
const titles = (body: string) => computeIssues(plan(body)).map((i) => i.title);

describe('dependencies', () => {
  it('lets a milestone fall on the day the bar before it ends', () => {
    const d = plan('## A\nbuild Jan 4 .. Jan 29 b7\ngate Jan 29 g7 after b7\nga Feb 1 a-ga after g7');
    expect(computeIssues(d).filter((i) => i.kind === 'dependency')).toEqual([]);
  });

  it('still flags a bar that starts the day its predecessor ends', () => {
    expect(titles('## A\nbuild Jan 4 .. Jan 29 b1\nbuild Jan 29 .. Feb 5 b2 after b1\nga Mar 1')).toContain('A Build (Jan 29 – Feb 5) starts before A Build (Jan 4 – Jan 29) finishes');
  });

  it('warns when a predecessor marked done still overlaps what waits on it', () => {
    const i = computeIssues(plan('## A\nbuild Jan 4 .. Apr 1\ngate Apr 30 fps-live done\nbuild Apr 27 .. May 6 ff after fps-live\nga Jun 1'));
    const dep = i.find((x) => x.kind === 'dependency')!;
    expect(dep.severity).toBe('warning');
    expect(dep.title).toBe('A Checkpoint is marked done, but its dates overlap A Build (Apr 27 – May 6)');
    expect(dep.detail).toContain('If it finished early, change its dates');
  });

  it('reports a loop once, as A → B → A, instead of a self-clash', () => {
    const i = computeIssues(plan('## Loop\nbuild Jan 4 .. Jan 20 la after lb\nbuild Feb 1 .. Feb 20 lb after la\nga Mar 1'));
    const loops = i.filter((x) => x.kind === 'cycle');
    expect(loops).toHaveLength(1);
    expect(loops[0]!.title).toBe('Dependencies go round in a circle: Loop Build (Jan 4 – Jan 20) → Loop Build (Feb 1 – Feb 20) → Loop Build (Jan 4 – Jan 20)');
    expect(loops[0]!.severity).toBe('error');
    expect(i.filter((x) => x.kind === 'dependency')).toEqual([]);
  });

  it('names which of several unlabelled milestones is involved', () => {
    const t = titles('## Cards\nbuild Jan 4 .. Mar 10 cb\ngate Mar 1 c1 after cb\ngate Mar 20 c2\nga Apr 1');
    expect(t).toContain('Cards Checkpoint (Mar 1) is before Cards Build finishes');
  });

  it('says a milestone "is on" a day rather than "starts"', () => {
    const i = computeIssues(plan('## A\nbuild Jan 4 .. Feb 10 b\ngate Feb 1 g after b\nga Mar 1'));
    expect(i.find((x) => x.kind === 'dependency')!.detail).toBe('Is on Feb 1 2027, but A Build ends Feb 10 2027.');
  });
});

describe('agreed dates at risk', () => {
  const chain = '## Chain\nbuild Mar 1 .. Jun 30 b4\ngate Jul 2 g4 after b4\ngate May 10 g5 after g4\nga May 25 ga5 after g5 fixed';

  it('follows the chain and names the cause', () => {
    const risk = computeIssues(plan(chain)).find((x) => x.agreed)!;
    expect(risk.title).toBe('Agreed date at risk: Chain GA');
    expect(risk.detail).toBe("Agreed for May 25 2027, but it can't happen before Jul 2 2027, because Chain Checkpoint (Jul 2) is on Jul 2 2027 (Chain Checkpoint (Jul 2) → Chain Checkpoint (May 10) → Chain GA).");
    expect(risk.days).toBe(38);
  });

  it('raises a direct clash once, as an agreed date at risk', () => {
    const i = computeIssues(plan('## A\nbuild Jan 4 .. Feb 10 b\nga Feb 1 a after b fixed'));
    expect(i.filter((x) => x.kind === 'dependency').map((x) => x.title)).toEqual(['Agreed date at risk: A GA']);
    expect(i[0]!.detail).toBe("Agreed for Feb 1 2027, but it can't happen before Feb 10 2027, because A Build ends Feb 10 2027.");
  });

  it('is quiet when the chain fits', () => {
    expect(computeIssues(plan('## A\nbuild Jan 4 .. Feb 10 b\ngate Feb 10 g after b\nga Feb 10 a after g fixed')).some((x) => x.agreed)).toBe(false);
  });
});

describe('buffer rule', () => {
  const body = '## A\nbuild Jan 4 .. Apr 30\ngate May 11 g\nga May 25 a after g';
  it('counts 14 days apart as 14 days, which meets a two-week rule', () => {
    const d = parse(`${HEAD}rule buffer 2w before ga\n# Goal\n${body}`);
    expect(computeIssues(d).filter((i) => i.kind === 'buffer')).toEqual([]);
  });
  it('reports the real gap when it falls short', () => {
    const d = parse(`${HEAD}rule buffer 3w before ga\n# Goal\n${body}`);
    expect(computeIssues(d).find((i) => i.kind === 'buffer')!.detail).toBe('14 days of buffer in A; your rule asks for 3 weeks.');
  });
});

describe('accepted warnings', () => {
  const text = `${HEAD}rule buffer 2w before ga\n# Goal\n## A\nbuild Jan 4 .. Apr 30 b\nga May 3 a after b accepted "Legal agreed to a short buffer"`;

  it('keeps the warning in the list, greyed, but out of the counts', () => {
    const i = computeIssues(parse(text));
    const buf = i.find((x) => x.kind === 'buffer')!;
    expect(buf.severity).toBe('accepted');
    expect(buf.accepted).toBe('Legal agreed to a short buffer');
    expect(buf.detail).toContain('Accepted: Legal agreed to a short buffer');
    expect(countable(i)).toEqual([]);
    expect(i[i.length - 1]).toBe(buf);
  });

  it('needs a reason', () => {
    expect(parse(`${HEAD}# G\n## A\nbuild Jan 4 .. Jan 9 accepted`).diagnostics[0]!.message).toContain('accepted needs a reason in quotes');
  });

  it('survives edits to the line and the company view', () => {
    const d = parse(text);
    const after = parse(setItemLabel(d, 'a', 'Launch'));
    expect(after.itemById.get('a')).toMatchObject({ label: 'Launch', accepted: 'Legal agreed to a short buffer' });
    const space = parseSpace('planspace "Co"\nteam a a.plan');
    const c = buildCompany(space, space.teams.map((ref) => ({ ref, doc: d })));
    expect(c.doc.items.find((x) => x.label === undefined && x.accepted)?.accepted).toBe('Legal agreed to a short buffer');
  });

  it('does not hide other kinds of problem', () => {
    const i = computeIssues(parse(`${HEAD}# G\n## A\nbuild 2026-11-01 .. 2026-11-20 w accepted "fine"\nbuild 2026-12-20 .. 2026-12-30 after w`));
    expect(i.find((x) => x.itemId === 'w')!.severity).not.toBe('accepted');
  });
});

describe('required phases', () => {
  it('skips finished initiatives and uses the phase name', () => {
    const t = titles('## Done\nbuild 2026-11-02 .. 2026-11-06 done\n## Open\nbuild Jan 4 .. Jan 9');
    expect(t).toEqual(['Open has no GA']);
  });

  it('skips phases the heading says it has none of', () => {
    const d = plan('## Quarterly report  no ga\nbuild Jan 4 .. Jan 9\n## Controls  no build ga  lanes one\ngate Feb 1');
    expect(d.initiatives.map((i) => [i.title, i.skips, i.lanes])).toEqual([['Quarterly report', ['ga'], undefined], ['Controls', ['build', 'ga'], 'one']]);
    expect(computeIssues(d).filter((i) => i.kind === 'missing-phase')).toEqual([]);
  });

  it('leaves a title that merely ends in "no <word>" alone', () => {
    expect(plan('## Say no more\nbuild Jan 4 .. Jan 9').initiatives[0]!.title).toBe('Say no more');
  });

  it('keeps "no ga" through heading edits', () => {
    const d = plan('## Report  no ga\nbuild Jan 4 .. Jan 9');
    const id = d.initiatives[0]!.id;
    expect(setLanes(d, id, 'one')).toContain('## Report  no ga  lanes one');
    expect(setBlocked(d, id, 'why')).toContain('## Report  no ga  blocked "why"');
    expect(renameInitiative(d, id, 'Filing')).toContain('## Filing  no ga');
    expect(setInitiativeWindow(d, id, { start: d.items[0]!.start, end: d.items[0]!.end })).toMatch(/## Report {2}Jan 4 .. Jan 9 {2}no ga/);
  });
});

describe('heading flags', () => {
  it('reads blocked only with its quoted reason', () => {
    expect(headingFlags('Payments blocked')).toEqual({ base: 'Payments blocked' });
    expect(headingFlags('Payments  blocked "Legal"').blocked).toEqual({ reason: 'Legal' });
    expect(headingFlags('Payments  blocked ""').blocked).toEqual({ reason: '' });
    const d = plan('## Payments blocked\nbuild Jan 4 .. Jan 9 p\n## Downstream\nbuild Feb 1 .. Feb 9 after p');
    expect(d.initiatives[0]).toMatchObject({ title: 'Payments blocked', blocked: undefined });
  });
});

describe('milestone dates', () => {
  it('warns about a range on a milestone, and keeps the start', () => {
    const d = plan('## A\ngate Jun 1 .. Jun 22 freeze-uk');
    expect(d.itemById.get('freeze-uk')!.end).toBe(d.itemById.get('freeze-uk')!.start);
    expect(d.diagnostics).toEqual([expect.objectContaining({ severity: 'warning', message: 'Checkpoint is a milestone, so it takes one date. Only Jun 1 is used; for a window, use a bar phase' })]);
  });
});

describe('order', () => {
  it('lists agreed dates first, then errors by days late, warnings, notes and accepted', () => {
    const d = plan([
      '## Late', 'build 2026-11-01 .. 2026-11-20 w', 'build 2026-12-20 .. 2026-12-30 after w',
      '## Small', 'build Jan 4 .. Jan 10 s1', 'build Jan 9 .. Jan 20 s2 after s1',
      '## Big', 'build Jan 4 .. Feb 10 g1', 'build Jan 9 .. Feb 20 g2 after g1',
      '## Promise', 'build Jan 4 .. Jan 12 p1', 'ga Jan 11 p2 after p1 fixed',
    ].join('\n'));
    const order = computeIssues(d).map((i) => `${i.severity}:${i.title}`);
    expect(order).toEqual([
      'error:Agreed date at risk: Promise GA',
      'error:Big Build (Jan 9 – Feb 20) starts before Big Build (Jan 4 – Feb 10) finishes',
      'error:Small Build (Jan 9 – Jan 20) starts before Small Build (Jan 4 – Jan 10) finishes',
      'warning:Late Build (Nov 1 – Nov 20) is 11 days late',
      'note:Late has no GA',
      'note:Small has no GA',
      'note:Big has no GA',
    ]);
  });

  it('sorts any list of issues the same way', () => {
    const mk = (id: string, severity: Issue['severity'], extra: Partial<Issue> = {}): Issue => ({ id, severity, kind: 'dependency', title: id, detail: '', ...extra });
    const sorted = sortIssues([mk('n', 'note'), mk('a', 'accepted'), mk('w', 'warning'), mk('e1', 'error', { days: 2 }), mk('e2', 'error'), mk('e3', 'error', { days: 9 }), mk('r', 'error', { agreed: true, days: 1 })]);
    expect(sorted.map((i) => i.id)).toEqual(['r', 'e3', 'e1', 'e2', 'w', 'n', 'a']);
  });
});
