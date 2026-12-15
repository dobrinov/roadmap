import { describe, expect, it } from 'vitest';
import { goalReport, parse } from '@gantt/core';
import { reportSvg, wrap } from '../src/reportImage';

const PLAN = `plan "Delivery"
today 2026-12-02
phase build "Build" blue solid required
# Last mile
## Electric vans
build Nov 2 .. Dec 18  chargers
# Hiring

// Work log. Delete a line to take it out.
note problem  on Dec 1 2026  about electric-vans as "Electric vans"  "Vans late & over budget"  need "Approve the lease"  doing "Asking two other suppliers"  context "Long background"
note delivered  on Dec 2 2026  topic "Security"  "Patched Rack"
`;

describe('the report as a picture', () => {
  it('wraps long lines to the width', () => {
    const lines = wrap('The van maker now delivers in late February, not end of January, so the van pilot can’t start on 1 Feb.', 300, 17);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe('The van maker now delivers in late February, not end of January, so the van pilot can’t start on 1 Feb.');
  });

  it('is as short as the report: the areas, what needs leaders, what we did, and every launch date', () => {
    const d = parse(PLAN);
    const svg = reportSvg(d, goalReport(d, d.today! - 2), { font: 'Inter' });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('30 Nov – 6 Dec 2026');
    // Each area at a glance.
    expect(svg).toContain('WHERE WE ARE');
    expect(svg).toContain('Last mile');
    expect(svg).toContain('WHAT WE DID');
    // A blocker that asks for help says so, in amber, not red, with the ask.
    expect(svg).toContain('WE NEED YOUR HELP · ELECTRIC VANS');
    expect(svg).toContain('Vans late &amp; over budget.');
    expect(svg).toContain('Ask: Approve the lease.');
    expect(svg).toContain('#FEF3C7');
    expect(svg).not.toContain('#D92D20');
    expect(svg).toContain('LAUNCH DATES');
    expect(svg).toContain('No launch dates.');
    // The delivery off the roadmap stays in the log, and is counted.
    expect(svg).not.toContain('Security');
    expect(svg).toContain('1 more thing in the log.');
    expect(svg).not.toContain('Asking two other suppliers');
    expect(svg).not.toContain('Long background');
  });

  it('carries only the sections chosen', () => {
    const d = parse(PLAN);
    const svg = reportSvg(d, goalReport(d, d.today! - 2), { font: 'Inter', sections: ['help', 'dates'] });
    expect(svg).toContain('WE NEED YOUR HELP · ELECTRIC VANS');
    expect(svg).toContain('LAUNCH DATES');
    expect(svg).not.toContain('WHERE WE ARE');
    expect(svg).not.toContain('WHAT WE DID');
  });
});
