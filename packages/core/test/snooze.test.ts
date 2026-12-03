import { describe, expect, it } from 'vitest';
import {
  buildCompany, canSnooze, computeIssues, countable, parse, parseSpace, renameInitiative, setBlocked, setDone, setInitiativeSnoozed,
  setItemLabel, setItemSnoozed, setLanes, snoozeTarget, dayFromYMD,
} from '../src';

const HEAD = `plan "Snooze"
range Nov 2026 .. Dec 2027
today 2026-12-01
rule buffer 2w before ga
phase build "Build" blue solid required
phase ga "GA" green milestone required
`;
const BODY = '## A\nbuild Jan 4 .. Apr 30 b\nga May 3 a after b';

describe('snoozed problems', () => {
  it('stay listed, greyed with the reason, but out of the counts until the day', () => {
    const i = computeIssues(parse(`${HEAD}# G\n${BODY} snoozed until Jan 12 "Waiting on legal"`));
    const buf = i.find((x) => x.kind === 'buffer')!;
    expect(buf.severity).toBe('snoozed');
    expect(buf.snoozed).toEqual({ until: dayFromYMD(2027, 0, 12), reason: 'Waiting on legal' });
    expect(buf.detail).toContain('Snoozed until Jan 12 2027: Waiting on legal');
    expect(countable(i)).toEqual([]);
  });

  it('count again from that day, and still say why they were snoozed', () => {
    const d = parse(`${HEAD.replace('today 2026-12-01', 'today 2027-01-12')}# G\n${BODY} snoozed until Jan 12 "Waiting on legal"`);
    const buf = computeIssues(d).find((x) => x.kind === 'buffer')!;
    expect(buf.severity).toBe('warning');
    expect(buf.detail).toContain('Snoozed until Jan 12: Waiting on legal');
  });

  it('needs a day and a reason, and says so once', () => {
    for (const bad of ['snoozed', 'snoozed until Jan 12', 'snoozed "why"', 'snoozed until Jan 12 .. Jan 20 "why"']) {
      const d = parse(`${HEAD}# G\n## A\nbuild Jan 4 .. Jan 9 ${bad}`);
      expect(d.diagnostics.map((x) => x.message)).toEqual([expect.stringContaining('snoozed needs a day and a reason')]);
    }
  });

  it('is written, kept and woken on the item line', () => {
    const d = parse(`${HEAD}# G\n${BODY}`);
    const z = { until: dayFromYMD(2027, 0, 12), reason: 'Waiting on "legal"' };
    const text = setItemSnoozed(d, 'a', z);
    expect(text).toMatch(/ga\s+May 3\s+a  after b  snoozed until Jan 12 "Waiting on 'legal'"$/m);
    const kept = parse(setDone(parse(setItemLabel(parse(text), 'a', 'Launch')), 'a', true));
    expect(kept.itemById.get('a')).toMatchObject({ label: 'Launch', done: true, snoozed: { reason: "Waiting on 'legal'" } });
    expect(parse(setItemSnoozed(parse(text), 'a', null)).itemById.get('a')!.snoozed).toBeUndefined();
    expect(() => setItemSnoozed(d, 'a', { until: z.until, reason: ' ' })).toThrow();
  });

  it('puts a blocked initiative aside on its heading, and keeps it through other heading edits', () => {
    const d = parse(`${HEAD}# G\n## Vendor portal  blocked "Legal"\nbuild Jan 4 .. Jan 9\nga Feb 1`);
    const text = setInitiativeSnoozed(d, 'vendor-portal', { until: dayFromYMD(2027, 1, 1), reason: 'Nothing to do till they reply' });
    expect(text).toContain('## Vendor portal  blocked "Legal"  snoozed until Feb 1 "Nothing to do till they reply"');
    let n = parse(text);
    expect(n.initiatives[0]).toMatchObject({ title: 'Vendor portal', blocked: { reason: 'Legal' }, snoozed: { reason: 'Nothing to do till they reply' } });
    expect(computeIssues(n).find((x) => x.kind === 'blocked')!.severity).toBe('snoozed');
    n = parse(setLanes(parse(renameInitiative(n, 'vendor-portal', 'Vendors')), 'vendors', 'one'));
    expect(n.initiatives[0]).toMatchObject({ title: 'Vendors', lanes: 'one', snoozed: { reason: 'Nothing to do till they reply' } });
    n = parse(setBlocked(n, 'vendors', null));
    expect(n.initiatives[0]!.snoozed?.reason).toBe('Nothing to do till they reply');
    expect(parse(setInitiativeSnoozed(n, 'vendors', null)).lines.find((l) => l.startsWith('## '))).toBe('## Vendors  lanes one');
  });

  it('only quiets the kinds of problem that belong to where it is written', () => {
    // On the initiative: its blocked flag, not its phases' problems. Broken lines can never be snoozed.
    const d = parse(`${HEAD}# G\n## A  blocked "x"  snoozed until Feb 1 "y"\nbuild Jan 4 .. Apr 30 b\nga May 3 a after b\nnope Jan 1`);
    const i = computeIssues(d);
    expect(i.find((x) => x.kind === 'buffer')!.severity).toBe('warning');
    expect(i.find((x) => x.kind === 'blocked')!.severity).toBe('snoozed');
    const diag = i.find((x) => x.kind === 'diagnostic')!;
    expect(canSnooze(diag)).toBe(false);
    expect(snoozeTarget(i.find((x) => x.kind === 'buffer')!)).toEqual({ itemId: 'a' });
    expect(snoozeTarget(i.find((x) => x.kind === 'blocked')!)).toEqual({ initiativeId: 'a' });
  });

  it('carries into the company view', () => {
    const d = parse(`${HEAD}# G\n## A  blocked "x"  snoozed until Feb 1 "y"\n${BODY.replace('## A\n', '')} snoozed until Jan 12 "z"`);
    const space = parseSpace('planspace "Co"\nteam a a.plan');
    const c = buildCompany(space, space.teams.map((ref) => ({ ref, doc: d })));
    expect(c.doc.items.find((x) => x.snoozed)?.snoozed?.reason).toBe('z');
    expect(c.doc.initiatives[0]!.snoozed?.reason).toBe('y');
  });
});
