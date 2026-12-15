import { describe, expect, it } from 'vitest';
import { areaOverview, findNewlyFinishedGoals, goalFinished, goalReport, parse, renameVision, setDone, setVisionArchived } from '../src';

const PLAN = 'plan "P"\nrange Nov 2026 .. Mar 2027\ntoday Dec 7 2026\n\n# Billing\n## Deposits\nbuild Nov 2 .. Nov 20  bill  done\nga Dec 1  bill-ga  after bill\n\n# Cards\n## Company cards\nbuild Dec 1 .. Jan 10  cc\n';
const WEEK = parse('plan "x"\ntoday Nov 30 2026\n').today!;

describe('archiving a goal', () => {
  it('asks once its last phase is done, and not again', () => {
    const d = parse(PLAN);
    expect(goalFinished(d.visions[0]!)).toBe(false);
    const after = setDone(d, 'bill-ga', true);
    expect(findNewlyFinishedGoals(PLAN, after)).toEqual(['billing']);
    expect(findNewlyFinishedGoals(after, after + '\n')).toEqual([]);
    // An initiative with no work yet is still ahead.
    expect(goalFinished(parse(after.replace('# Cards', '## Next\n\n# Cards')).visions[0]!)).toBe(false);
    // An archived goal isn't asked about.
    const archived = setVisionArchived(parse(PLAN), 'billing', true);
    expect(findNewlyFinishedGoals(archived, setDone(parse(archived), 'bill-ga', true))).toEqual([]);
  });

  it('is a flag on the heading that keeps the goal, its id and its name', () => {
    const t = setVisionArchived(parse(PLAN), 'billing', true);
    expect(t).toContain('# Billing  archived\n');
    const d = parse(t);
    expect(d.visions[0]).toMatchObject({ id: 'billing', title: 'Billing', archived: true });
    expect(parse(renameVision(d, 'billing', 'Deposits billing')).visions[0]).toMatchObject({ title: 'Deposits billing', archived: true });
    expect(setVisionArchived(d, 'billing', false)).toBe(PLAN);
  });

  it('leaves the report\'s areas', () => {
    const d = parse(setVisionArchived(parse(setDone(parse(PLAN), 'bill-ga', true)), 'billing', true));
    expect(areaOverview(goalReport(d, WEEK)).map((a) => a.name)).toEqual(['Cards']);
  });
});
