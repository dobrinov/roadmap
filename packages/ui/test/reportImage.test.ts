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

  it('is the overview for leaders: what needs them, each goal with its light and one line, without the details', () => {
    const d = parse(PLAN);
    const svg = reportSvg(d, goalReport(d, d.today! - 2), { font: 'Inter' });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('30 Nov – 6 Dec 2026');
    expect(svg).toContain('Last mile');
    expect(svg).toContain('Vans late &amp; over budget');
    expect(svg).toContain('1 problem');
    expect(svg).toContain('#D92D20');
    // The report answers three questions.
    // Three questions: progress in every area, what's blocked or needs help, and the release schedule.
    expect(svg).toContain('AREAS · HOW SURE WE ARE');
    expect(svg).toContain('No progress logged this week.');
    expect(svg).toContain('RISKS, BLOCKERS AND HELP NEEDED');
    expect(svg).toContain('New · Electric vans · Blocked: Vans late &amp; over budget. Help needed: Approve the lease.');
    expect(svg).toContain('RELEASE SCHEDULE');
    expect(svg).toContain('No release dates changed.');
    // The delivery off the roadmap stays in the log, and is counted.
    expect(svg).not.toContain('Security');
    expect(svg).toContain('1 more thing in the log.');
    expect(svg).not.toContain('Asking two other suppliers');
    expect(svg).not.toContain('Long background');
  });
});
