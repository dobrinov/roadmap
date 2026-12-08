import { describe, expect, it } from 'vitest';
import { findDateMoves, groupDateMoves, logDateChanges, parse, rippleDates, setDatesOf, weekEntries, weekOf } from '../src';

const PLAN = [
  'plan "DD"', 'range Nov 2026 .. Mar 2027', 'today Dec 8 2026', '',
  '# Direct debit',
  '## BECS',
  'build  Nov 13 .. Nov 19  build-becs  done',
  'wait   Dec 4 .. Dec 10   legal  "Legal approval"  after build-becs',
  'beta   Dec 12 .. Jan 31  beta  after legal',
  'ga     Feb 1             ga  after beta',
  'ga     Feb 20            late-ga  fixed  after beta',
  '## CA',
  'ga     when ready        ga-ca  after legal',
  '## Pricing',
  'build  Jan 4 .. Jan 20   pricing  after legal',
  '',
].join('\n');
const day = (s: string) => parse(`plan "x"\ntoday ${s}\n`).today!;

describe('what a date change pushes', () => {
  it('moves what would start too early, just far enough, all the way down', () => {
    const d = parse(PLAN);
    const r = rippleDates(d, 'legal', day('Dec 4 2026'), day('Dec 17 2026'));
    const byId = Object.fromEntries(r.map((x) => [x.id, x]));
    // The beta started two days after Legal ends; now it has to start the day after.
    expect(byId.beta!.to).toEqual({ start: day('Dec 18 2026'), end: day('Feb 6 2027') });
    expect(byId.ga!.to.start).toBe(day('Feb 6 2027'));
    expect(byId['late-ga']).toBeUndefined();
    // Pricing has room to spare, so it stays.
    expect(byId.pricing).toBeUndefined();
    // A "when ready" launch moves by itself.
    expect(byId['ga-ca']).toMatchObject({ auto: true });
  });

  it('leaves an agreed date where it is and says it clashes', () => {
    const d = parse(PLAN);
    const r = rippleDates(d, 'legal', day('Dec 4 2026'), day('Jan 10 2027'));
    expect(r.find((x) => x.id === 'late-ga')).toMatchObject({ fixed: true, to: { start: day('Feb 20 2027') } });
  });

  it('moves nothing because of work kept where it is', () => {
    const d = parse(PLAN);
    const r = rippleDates(d, 'legal', day('Dec 4 2026'), day('Dec 17 2026'), new Set(['beta']));
    expect(r.map((x) => x.id)).toEqual(['ga-ca']);
  });

  it('writes several new dates in one change', () => {
    const d = parse(PLAN);
    const next = setDatesOf(d, [
      { id: 'legal', start: day('Dec 4 2026'), end: day('Dec 17 2026') },
      { id: 'beta', start: day('Dec 18 2026'), end: day('Feb 6 2027') },
    ]);
    expect(findDateMoves(PLAN, next).map((m) => m.id).sort()).toEqual(['beta', 'ga-ca', 'legal']);
  });
});

describe('date changes logged together', () => {
  it('are one entry, with the reason they share', () => {
    const d = parse(PLAN);
    const next = setDatesOf(d, [
      { id: 'legal', start: day('Dec 4 2026'), end: day('Dec 17 2026') },
      { id: 'beta', start: day('Dec 18 2026'), end: day('Feb 6 2027') },
      { id: 'pricing', start: day('Jan 11 2027'), end: day('Jan 27 2027') },
    ]);
    const logged = logDateChanges(next, findDateMoves(PLAN, next), day('Dec 8 2026'), {
      by: 'deyan', reason: 'Legal wants another review', each: { pricing: { reason: 'Team is busy' } },
    });
    const withNote = `${logged}note happened  on Dec 8 2026  "Something else"\n`;
    const items = groupDateMoves(weekEntries(parse(withNote), weekOf(day('Dec 8 2026'))));
    const moved = items.filter((g) => g.moves.length);
    expect(moved).toHaveLength(1);
    expect(moved[0]!.moves.map((m) => m.text)).toEqual(['Legal wants another review', 'Legal wants another review', 'Legal wants another review', 'Team is busy']);
    expect(moved[0]!.reason).toBe('Legal wants another review');
    expect(items.filter((g) => !g.moves.length)).toHaveLength(1);
  });
});
