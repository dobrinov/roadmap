import { describe, expect, it } from 'vitest';
import { parse } from '@gantt/core';
import { DEFAULT_PRESENT, presentWindow } from '../src/Presentation';

const day = (s: string) => parse(`plan "x"\ntoday ${s}\n`).today!;
const today = day('Nov 28 2026');

describe('presentation window', () => {
  it('starts at the last presentation and ends some weeks ahead', () => {
    const w = presentWindow({ ...DEFAULT_PRESENT, fromKind: 'last', toKind: 'weeks', aheadWeeks: 4 }, today, day('Nov 3 2026'));
    expect(w).toMatchObject({ from: day('Nov 3 2026'), to: today + 28, since: 'since Nov 3', until: 'in the next 4 weeks' });
  });

  it('takes picked dates, and ignores ones on the wrong side of today', () => {
    const w = presentWindow({ ...DEFAULT_PRESENT, fromKind: 'date', fromDate: '2026-10-01', toKind: 'date', toDate: '2027-02-15' }, today, null);
    expect(w).toMatchObject({ from: day('Oct 1 2026'), to: day('Feb 15 2027'), since: 'since Oct 1', until: 'until Feb 15' });
    const bad = presentWindow({ ...DEFAULT_PRESENT, fromKind: 'date', fromDate: '2027-01-01', toKind: 'all' }, today, null);
    expect(bad).toMatchObject({ from: today, since: '', to: Number.MAX_SAFE_INTEGER });
  });

  it('falls back to today when there was no last time', () => {
    expect(presentWindow({ ...DEFAULT_PRESENT, fromKind: 'last' }, today, null).from).toBe(today);
  });
});
