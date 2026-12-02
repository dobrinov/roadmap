import { describe, expect, it } from 'vitest';
import { buildCompany, insertItem, parse, parseSpace, setAudience, setDescription } from '../src';

const HEAD = `plan "Payments"
today 2026-12-01
phase build "Build" blue solid required
phase ga "GA" green milestone required
`;

describe('who sees an initiative', () => {
  it('reads customer words and internal under the heading, around the description', () => {
    const d = parse(`${HEAD}# Payouts\n## Instant payouts\n> Payouts in minutes, every day.\npublic "Get paid out in minutes,"\npublic "any day of the week."\nbuild Nov 1 .. Dec 6\n## Fraud rules v2\ninternal\n> Rules learn from chargebacks.\nga Nov 26 done\n`);
    expect(d.diagnostics).toEqual([]);
    const [a, b] = d.initiatives;
    expect(a).toMatchObject({ description: 'Payouts in minutes, every day.', public: 'Get paid out in minutes, any day of the week.' });
    expect(a!.internal).toBeUndefined();
    // The description still reads after an `internal` line.
    expect(b).toMatchObject({ internal: true, description: 'Rules learn from chargebacks.' });
    expect(b!.public).toBeUndefined();
  });

  it('leaves phases called public or internal alone, and warns about lines outside an initiative', () => {
    const d = parse(`plan "P"\ntoday 2026-12-01\nphase public "Public" green milestone\nphase internal "Internal" blue solid\n# G\npublic "Too early"\n## A\npublic Jan 5\ninternal Dec 1 .. Dec 20\n`);
    expect(d.items.map((it) => it.phase)).toEqual(['public', 'internal']);
    expect(d.initiatives[0]!.public).toBeUndefined();
    expect(d.diagnostics.map((x) => x.message)).toEqual([expect.stringMatching(/^public "…" goes under an initiative/)]);
  });

  it('writes, replaces and removes them under the description', () => {
    const src = `${HEAD}# Payouts\n## Instant payouts\n> Payouts in minutes.\nbuild Nov 1 .. Dec 6\n`;
    let t = setAudience(parse(src), 'instant-payouts', { public: 'Get "paid" in minutes' });
    expect(t).toContain('> Payouts in minutes.\npublic "Get \'paid\' in minutes"\nbuild');
    t = setAudience(parse(t), 'instant-payouts', { internal: true });
    expect(t).toContain('public "Get \'paid\' in minutes"\ninternal\nbuild');
    t = setAudience(parse(t), 'instant-payouts', { public: null, internal: false });
    expect(t).toBe(src);
  });

  it('moves a public line written lower down up under the heading', () => {
    const t = setAudience(parse(`${HEAD}# P\n## A\nbuild Nov 1 .. Dec 6\npublic "Old"\n`), 'a', { public: 'New' });
    expect(t).toBe(`${HEAD}# P\n## A\npublic "New"\nbuild Nov 1 .. Dec 6\n`);
  });

  it('keeps public and internal when the description changes or work is added', () => {
    const src = `${HEAD}# P\n## A\npublic "For customers"\ninternal\n`;
    expect(setDescription(parse(src), '#a', 'What it is')).toBe(`${HEAD}# P\n## A\n> What it is\npublic "For customers"\ninternal\n`);
    const added = insertItem(parse(src), 'a', { phase: 'build', start: parse(src).today!, end: parse(src).today! + 10, after: [] }).text;
    expect(parse(added).initiatives[0]).toMatchObject({ public: 'For customers', internal: true });
    expect(added.indexOf('internal')).toBeLessThan(added.lastIndexOf('build '));
  });

  it('carries descriptions and customer words into the company view', () => {
    const space = parseSpace('space "Co"\nteam a a.roadmap\n');
    const co = buildCompany(space, [
      { ref: space.teams[0]!, doc: parse(`${HEAD}# G\n## A\n> Inside "words"\npublic "Outside words"\ninternal\nga Dec 22\n`) },
    ]);
    expect(co.doc.initiatives[0]).toMatchObject({ description: 'Inside "words"', public: 'Outside words', internal: true });
  });
});
