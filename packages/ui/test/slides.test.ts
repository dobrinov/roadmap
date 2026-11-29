import { describe, expect, it } from 'vitest';
import { buildCompany, computeIssues, parse, parseSpace } from '@gantt/core';
import { SAMPLE_COMPANY } from '../../core/test/fixtures';
import { computeLayout } from '../src/layout';
import {
  PAGE_ROWS, RISK_ROWS, baselineRows, delivered, goalCount, keyDates, netMoves, pageTitle, paginate, rankRisks, spanText, teamOf,
} from '../src/slides';

const day = (s: string) => parse(`plan "x"\ntoday ${s}\n`).today!;

/** A plan with a dozen launches ahead (one agreed, one already done) and some finished work behind. */
const PLAN = [
  'plan "Launches"',
  'today 2026-11-28',
  'range Sep 2026 .. Jun 2027',
  '# Grow',
  '## Markets',
  'build Sep 1 .. Oct 30  mk-build  done',
  'beta Nov 2 .. Nov 20  mk-beta  done',
  'ga Nov 10  missed',
  ...Array.from({ length: 12 }, (_, k) => `ga ${['Dec', 'Jan', 'Feb', 'Mar'][k % 4]} ${k + 2}  l${k}`),
  'ga Dec 1  over  done',
  'ga Apr 30  agreed  fixed',
  '',
].join('\n');
const doc = parse(PLAN);
const today = doc.today!;

/** Every row on exactly one page, no page over the limit: what a header counts is what the slides list. */
function expectAllListed<T>(rows: T[], size: number) {
  const pages = paginate(rows, size);
  expect(pages.flat()).toEqual(rows);
  for (const p of pages) expect(p.length).toBeLessThanOrEqual(size);
  expect(pages.length).toBe(Math.ceil(rows.length / size));
}

describe('slide lists', () => {
  it('paginates instead of cutting, and titles continuation slides', () => {
    expectAllListed(Array.from({ length: 19 }, (_, k) => k), PAGE_ROWS);
    expectAllListed(Array.from({ length: 13 }, (_, k) => k), RISK_ROWS);
    expect(paginate([], PAGE_ROWS)).toEqual([]);
    expect(pageTitle('Key dates ahead', 1, 3)).toBe('Key dates ahead (2 of 3)');
    expect(pageTitle('Key dates ahead', 0, 1)).toBe('Key dates ahead');
  });

  it('lists every key date ahead, agreed ones first, and leaves out done ones', () => {
    const rows = keyDates(doc, today, Number.MAX_SAFE_INTEGER);
    expect(rows).toHaveLength(13);
    expect(rows[0]!.id).toBe('agreed');
    expect(rows.some((r) => r.id === 'over')).toBe(false);
    // After the agreed date, by date.
    const rest = rows.slice(1).map((r) => r.start);
    expect(rest).toEqual([...rest].sort((a, b) => a - b));
    expectAllListed(rows, PAGE_ROWS);
  });

  it('counts finished bars as delivered, and never a past milestone that is not done', () => {
    const rows = delivered(doc, day('Sep 1 2026'));
    expect(rows.map((r) => r.id)).toEqual(['over', 'mk-beta', 'mk-build']);
    expect(rows.some((r) => r.id === 'missed')).toBe(false);
    // The window's start counts: work that ended before it was shown last time.
    expect(delivered(doc, day('Nov 1 2026')).map((r) => r.id)).toEqual(['over', 'mk-beta']);
  });

  it('puts agreed-date risks first, then errors, then the latest work', () => {
    const plan = parse([
      'plan "Risks"', 'today 2026-11-28', '# G', '## A',
      // Late work that something still waits on, the less late first in the file.
      'build Nov 1 .. Nov 20  newer', 'build Oct 1 .. Oct 30  old',
      'beta Dec 1 .. Dec 5  after newer', 'beta Dec 6 .. Dec 9  after old',
      'build Nov 1 .. Dec 20  b1', 'ga Dec 10  ga1  after b1  fixed', '',
    ].join('\n'));
    const ranked = rankRisks(plan, computeIssues(plan), plan.today!);
    expect(ranked[0]!.title).toMatch(/^Agreed date at risk/);
    const late = ranked.filter((x) => x.kind === 'overdue').map((x) => x.itemId);
    expect(late).toEqual(['old', 'newer']);
  });

  it('shows one row per item that moved, from first to last, agreed dates and big moves first', () => {
    const plan = parse([
      'plan "Moves"', 'today 2026-11-28', '# G', '## A',
      'build Dec 1 .. Dec 20  b', 'ga Jan 20  g  fixed', 'beta Jan 1 .. Jan 10  s', '',
      'moved b  Nov 1 2026 .. Nov 20 2026  to  Nov 15 2026 .. Dec 4 2026  on Nov 2 2026',
      'moved b  Nov 15 2026 .. Dec 4 2026  to  Dec 1 2026 .. Dec 20 2026  on Nov 10 2026',
      'moved s  Jan 2 2027 .. Jan 11 2027  to  Jan 1 2027 .. Jan 10 2027  on Nov 12 2026',
      'moved g  Jan 13 2027  to  Jan 20 2027  on Nov 20 2026',
      'moved g  Jan 1 2027  to  Jan 2 2027  on Sep 1 2026',
    ].join('\n'));
    const rows = netMoves(plan, plan.dateChanges, day('Oct 1 2026'));
    expect(rows.map((r) => r.change.id)).toEqual(['g', 'b', 's']);
    const b = rows.find((r) => r.change.id === 'b')!;
    expect([b.from, b.to, b.days]).toEqual(['Nov 1 – Nov 20', 'Dec 1 – Dec 20', 30]);
  });

  it('keeps every reason, and the re-scope, when it nets moves of one item', () => {
    const plan = parse([
      'plan "R"', 'today 2026-11-28', '# G', '## A', 'build Dec 1 2026 .. Dec 20 2026  b',
      'moved b  Nov 1 2026 .. Nov 20 2026  to  Nov 8 2026 .. Nov 27 2026  on Oct 5 2026  because "Vendor late"',
      'moved b  Nov 8 2026 .. Nov 27 2026  to  Dec 1 2026 .. Dec 20 2026  on Oct 20 2026  rescope  because "Added Wear OS"',
    ].join('\n'));
    const [b] = netMoves(plan, plan.dateChanges, day('Oct 1 2026'));
    expect(b).toMatchObject({ from: 'Nov 1 – Nov 20', to: 'Dec 1 – Dec 20', reason: 'Vendor late; Added Wear OS', rescope: true });
  });

  it('merges a new date and being marked done into one baseline row, biggest first', () => {
    const before = parse('plan "B"\ntoday 2026-11-28\n# G\n## A\nbuild Nov 1 .. Nov 20  a\nbuild Dec 1 .. Dec 5  b\nbeta Jan 1 .. Jan 10  c\nga Feb 1  d  fixed\n');
    const after = parse('plan "B"\ntoday 2026-11-28\n# G\n## A\nbuild Nov 1 .. Nov 27  a  done\nbuild Dec 1 .. Dec 5  b  done\nbeta Jan 1 .. Feb 10  c\nga Feb 3  d  fixed\n');
    const rows = baselineRows(before, after);
    expect(rows.map((r) => r.key)).toEqual(['d', 'c', 'a', 'b']);
    expect(rows.find((r) => r.key === 'a')).toMatchObject({ from: 'Nov 1 – Nov 20', to: 'Nov 1 – Nov 27, done' });
    expect(rows.find((r) => r.key === 'b')).toMatchObject({ from: 'open', to: 'done' });
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  it('says the year when a stretch crosses one', () => {
    expect(spanText(day('Mar 1 2027'), day('Jun 30 2027'))).toBe('Mar 1 – Jun 30');
    expect(spanText(day('Nov 1 2026'), day('Feb 28 2027'))).toBe('Nov 1, 2026 – Feb 28, 2027');
  });
});

describe('company slides', () => {
  const space = parseSpace(SAMPLE_COMPANY['company.planspace']!);
  const c = buildCompany(space, space.teams.map((ref) => ({ ref, doc: parse(SAMPLE_COMPANY[ref.path]!) })));
  const company = parse(c.text);

  it('names the team of a key date, and counts a goal shared by teams once', () => {
    const it0 = company.items[0]!;
    expect(teamOf(company, it0)).toBeTruthy();
    const shared = [...company.visions, { ...company.visions[0]!, id: 'copy' }];
    expect(goalCount(shared)).toBe(goalCount(company.visions));
  });

  it('fits At a glance to one folded row per team', () => {
    const teams = company.sections.map((x, k) => ({ id: `team-${k + 1}`, title: x.title, visionIds: x.visionIds }));
    const l = computeLayout(company, {
      zoom: 'quarter', hiddenPhases: {}, company: true, hideUndecided: true, sections: teams,
      collapsed: Object.fromEntries(teams.map((t) => [`plan:${t.id}`, true])), fitWidth: 1000,
    }, computeIssues(company));
    expect(l.rows.map((r) => r.kind)).toEqual(teams.map(() => 'section'));
    // The whole timeline fits the width it is given.
    expect(l.width).toBe(1000);
  });
});

describe('fitting a chart to a slide', () => {
  it('spreads the window over exactly the given width, however long it is', () => {
    const win = { start: day('Jun 21 2026'), end: day('Nov 30 2026') };
    const l = computeLayout(doc, { zoom: 'month', collapsed: {}, hiddenPhases: {}, window: win, fitWidth: 1200 }, []);
    expect(l.width).toBe(1200);
    const wide = computeLayout(doc, { zoom: 'month', collapsed: {}, hiddenPhases: {}, fitWidth: 600 }, []);
    expect(wide.width).toBe(600);
  });
});
