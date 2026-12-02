import { describe, expect, it } from 'vitest';
import { addNote, draftUpdate, parse, weekEntries, weekOf } from '@gantt/core';
import { updateSvg, wrap } from '../src/updateImage';

const PLAN = `plan "Delivery"
today 2026-12-02
phase build "Build" blue solid required
# Goal
## Electric vans
build Nov 2 .. Dec 18  chargers
`;

describe('the update as a picture', () => {
  it('wraps long lines to the width', () => {
    const lines = wrap('The van maker now delivers in late February, not end of January, so the van pilot can’t start on 1 Feb.', 300, 17);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe('The van maker now delivers in late February, not end of January, so the van pilot can’t start on 1 Feb.');
  });

  it('draws the headline, sections with status, and the asks', () => {
    let d = parse(PLAN);
    const vans = d.initiatives[0]!;
    d = parse(addNote(d, { kind: 'problem', on: d.today!, about: vans.id, aboutName: vans.title, text: 'Vans late & over budget', need: 'Approve the lease' }));
    const week = weekOf(d.today!);
    const entries = weekEntries(d, week);
    const draft = { ...draftUpdate(d, week, entries), headline: 'Vans slip to spring' };
    const svg = updateSvg(d, draft, entries, { font: 'Inter' });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('Vans slip to spring');
    expect(svg).toContain('Electric vans');
    expect(svg).toContain('At risk');
    expect(svg).toContain('Vans late &amp; over budget');
    expect(svg).toContain('DECISION NEEDED');
    expect(svg).toContain('30 Nov – 4 Dec 2026');
  });
});
