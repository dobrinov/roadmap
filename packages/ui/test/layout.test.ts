import { describe, expect, it } from 'vitest';
import { computeIssues, parse } from '@gantt/core';
import { SAMPLE_PLAN, SAMPLE_COMPANY } from '../../core/test/fixtures';
import { type ViewState, computeLayout, defaultView, fillLayout, fitLabel, msRight, placeLabels, relatedTo, setAllGroups, todayLabelLeft, toggleGroup, upstreamOf, type Seg, placeCard } from '../src/layout';
import { pillColors } from '../src/Marks';
import { lightTheme } from '../src/theme';

const expandedView = (d: typeof doc) => setAllGroups(defaultView(d), false);

const doc = parse(SAMPLE_PLAN);
const issuesOf = (d: typeof doc) => computeIssues(d);
const sample = doc;
const issues = computeIssues(doc);

describe('layout', () => {
  for (const zoom of ['day', 'week', 'month', 'quarter'] as const) {
    it(`lays out ${zoom}`, () => {
      const l = computeLayout(doc, { ...defaultView(doc), zoom }, issues);
      expect(l.rows.length).toBeGreaterThan(3);
      expect(new Set(l.rows.map((r) => r.key)).size).toBe(l.rows.length);
      expect(l.width).toBeGreaterThan(100);
    });
  }

  it('shows a parent timeline only when collapsed', () => {
    const view = { ...expandedView(doc), zoom: 'month' as const };
    const v = doc.visions.find((x) => x.initiatives.some((i) => !i.maybe && i.items.length))!;
    const row = (l: ReturnType<typeof computeLayout>) => l.rows.find((r) => r.key === `v:${v.id}`)!;
    expect(row(computeLayout(doc, view, issues)).segs).toHaveLength(0);
    // Groups start collapsed in the app.
    expect(row(computeLayout(doc, { ...defaultView(doc), zoom: 'month' }, issues)).expanded).toBe(false);
    expect(row(computeLayout(doc, { ...view, collapsed: { [v.id]: true } }, issues)).segs.length).toBeGreaterThan(0);
    const week = computeLayout(doc, { ...view, zoom: 'week' }, issues);
    expect(week.rows.filter((r) => r.kind === 'initiative' && !r.undecided).every((r) => r.segs.every((g) => g.kind === 'note'))).toBe(true);
  });
});

describe('lanes', () => {
  it('gives phases that run at the same time their own lanes', () => {
    const l = computeLayout(doc, expandedView(doc), issues);
    const nz = l.rows.find((r) => r.title === 'NZ launch')!;
    expect(nz.h).toBeGreaterThan(36);
    expect(l.itemY.get('nz-build')).not.toBe(l.itemY.get('nz-licence'));
    // Bars in a row never overlap one another.
    const bars = nz.segs.filter((g) => g.kind === 'bar') as Array<Extract<typeof nz.segs[number], { kind: 'bar' }>>;
    for (const a of bars) for (const b of bars) if (a !== b && a.top === b.top) expect(a.x + a.w <= b.x || b.x + b.w <= a.x).toBe(true);
    // A row with nothing overlapping keeps its usual height.
    expect(l.rows.find((r) => r.title === 'Virtual cards')!.h).toBe(36);
  });

  it('follows the lane choice: one line, auto or a lane per phase', () => {
    const height = (src: string, title: string) => computeLayout(parse(src), expandedView(parse(src)), []).rows.find((r) => r.title === title)!;
    const one = height(`${SAMPLE_PLAN}\nlanes one`, 'NZ launch');
    expect(one.h).toBe(36);
    expect(one.lanes).toMatchObject({ mode: 'one', own: false, overlaps: true });
    const split = height(SAMPLE_PLAN.replace('## AU/NZ region', '## AU/NZ region  lanes split'), 'AU/NZ region');
    // Build, the wait and Beta each get a lane; the GA launch joins Beta's.
    expect(split.lanes).toMatchObject({ mode: 'split', own: true, count: 3 });
  });
});

describe('blocked', () => {
  it('names a folded goal\'s work with its initiative, so "UK/CA" reads "Company cards UK/CA"', () => {
    const d = parse('plan "A"\ntoday 2026-11-27\n# Cards\n## Company cards\nbuild Dec 1 +2w cc-build\nga Jan 18 cc-uk "UK/CA"\nga Feb 1 cc-eu "Company cards in the EU"');
    const l = computeLayout(d, defaultView(d), computeIssues(d));
    const spots = l.rows.find((r) => r.kind === 'vision')!.spots!.map((x) => x.title);
    expect(spots).toEqual(['Company cards Build', 'Company cards UK/CA', 'Company cards in the EU']);
  });

  it('says why an initiative is blocked on its name, with no extra mark in the chart', () => {
    const l = computeLayout(doc, expandedView(doc), issues);
    const row = l.rows.find((r) => r.title === 'Vendor portal')!;
    expect(row.blocked).toBe("Legal hasn't signed off the vendor terms");
    expect(row.segs.some((g) => g.kind === 'note')).toBe(false);
  });

  it('fills a blocked initiative\'s open bars and milestones red, and everything waiting on it too, outlined dashed', () => {
    const d = parse('plan "A"\ntoday 2026-11-27\n# V\n## One  blocked "why"\nbuild Dec 1 +2w one-build\nga Dec 20 one-ga after one-build\n## Two\nbuild Jan 4 +2w two-build after one-ga\nga Feb 1 two-ga after two-build');
    for (const zoom of ['week', 'month'] as const) {
      for (const company of [false, true]) {
        const l = computeLayout(d, { ...expandedView(d), zoom, company }, computeIssues(d));
        const segs = l.rows.flatMap((r) => r.segs);
        const segOf = (id: string) => segs.find((g) => (g.kind === 'bar' && g.itemIds.includes(id)) || (g.kind === 'ms' && g.itemId === id)) as { colors: { border: string }; waiting?: boolean; tip: string } | undefined;
        if (company && zoom === 'month') {
          // Summarised: the waiting initiative's bar is tinted at risk.
          const two = l.rows.find((r) => r.title === 'Two')!;
          expect(two.segs.find((g) => g.kind === 'pill')).toMatchObject({ tone: 'risk' });
          continue;
        }
        expect(segOf('one-build')).toMatchObject({ colors: { border: '#DC2626' }, waiting: false });
        expect(segOf('one-ga')?.colors.border).toBe('#DC2626');
        // Waiting, all the way down: red as well, with a dashed outline and a tooltip that says why.
        for (const id of ['two-build', 'two-ga']) {
          expect(segOf(id)?.colors.border).toBe('#DC2626');
          expect(segOf(id)?.waiting).toBe(true);
          expect(segOf(id)?.tip).toContain('waiting on One, which is blocked');
        }
      }
    }
  });

  it('draws a when-ready milestone teal, on the day its work ends, unless what it waits on is blocked', () => {
    const src = 'plan "A"\ntoday 2026-11-27\n# V\n## One\nbuild Dec 1 +2w one-build\nga when ready one-ga after one-build\n';
    for (const [text, border] of [[src, '#0D9488'], [src.replace('## One', '## One  blocked "why"'), '#DC2626']] as const) {
      const d = parse(text);
      const l = computeLayout(d, { ...expandedView(d), zoom: 'week' }, computeIssues(d));
      const ga = l.rows.flatMap((r) => r.segs).find((g) => g.kind === 'ms' && g.itemId === 'one-ga') as { colors: { border: string }; tip: string };
      expect(ga.colors.border).toBe(border);
      if (border === '#0D9488') expect(ga.tip).toContain('when what it waits on is ready');
    }
  });

  it('a dot takes its worst problem\'s colour and lists every problem on the row, and a goal\'s lists everything under it', () => {
    // One is late (a warning) and blocked (red); Two waits on it.
    const d = parse('plan "A"\ntoday 2026-11-27\n# V\n## One  blocked "why"\nbuild Nov 1 +2w one-build\nga Dec 20 one-ga after one-build\n## Two\nbuild Jan 4 +2w two-build after one-ga');
    const l = computeLayout(d, expandedView(d), computeIssues(d));
    const one = l.rows.find((r) => r.title === 'One')!;
    expect(one.status?.tone).toBe('risk');
    expect(one.problems?.[0]).toBe('Blocked: why');
    expect(one.problems!.length).toBeGreaterThan(1);
    const goal = l.rows.find((r) => r.kind === 'vision' && r.title === 'V')!;
    expect(goal.status?.tone).toBe('risk');
    expect(goal.problems).toEqual(expect.arrayContaining(['One: Blocked: why', 'Two: Waiting on One, which is blocked']));
    expect(goal.problems!.length).toBe(one.problems!.length + 1);
    // Late and blocked: the bar, its "+Nd" badge and the late line are red.
    const segs = one.segs;
    expect(segs.find((g) => g.kind === 'bar' && g.itemIds.includes('one-build'))).toMatchObject({ late: expect.stringMatching(/^\+\d+d$/), blocked: true });
    expect(segs.find((g) => g.kind === 'tail' && g.itemId === 'one-build')).toMatchObject({ blocked: true });
  });
});

describe('launch labels', () => {
  it('a link from a launch leaves from its diamond, not after its label', () => {
    const d = parse('plan "A"\ntoday 2026-11-27\n# V\n## One  blocked "why"\nbuild Dec 1 +2w one-build\nga Jan 20 one-ga after one-build\n## Two\nbuild Mar 1 +2w two-build after one-ga');
    const l = computeLayout(d, expandedView(d), computeIssues(d));
    const row = l.rows.find((r) => r.title === 'One')!;
    const ms = row.segs.find((g) => g.kind === 'ms' && g.itemId === 'one-ga') as { cx: number; size: number; label: string; showLabel: boolean };
    expect(ms.showLabel).toBe(true);
    const end = msRight(ms, l.scale);
    const dep = l.deps.find((x) => x.from === 'one-ga' && x.to === 'two-build')!;
    // From its right corner, in the room before its label: not from after the label.
    expect(Number(/^M([\d.]+)/.exec(dep.d)![1])).toBeLessThan(end - 20);
    expect(Number(/^M([\d.]+)/.exec(dep.d)![1])).toBeGreaterThan(ms.cx);
  });
});

describe('timeframes', () => {
  it('draws a timeframe with no phases as one bar, and behind phases as a track', () => {
    const d = parse('plan "A"\ntoday 2026-11-27\n# V\n## Gift cards  Apr .. Jun 2027\n## NZ launch  Jan .. Mar 2027\nbuild Jan 4 .. Feb 5 nz');
    const l = computeLayout(d, expandedView(d), computeIssues(d));
    const band = (title: string) => l.rows.find((r) => r.title === title)!.segs.find((g) => g.kind === 'band') as { variant?: string } | undefined;
    expect(band('Gift cards')?.variant).toBe('window');
    expect(band('NZ launch')?.variant).toBe('track');
  });
});

describe('time columns', () => {
  it('shows weeks, months or quarters to match the zoom', () => {
    const at = (zoom: 'week' | 'month' | 'quarter', d = doc) => computeLayout(d, { ...expandedView(d), zoom }, issuesOf(d)).months;
    const weeks = at('week');
    expect(weeks.length).toBeGreaterThan(at('month').length * 4 - 1);
    // Weeks show only their ISO number (Nov 23 2026 starts week 48); a line marks where the new year begins.
    expect(weeks.map((m) => m.label)).toContain('W48');
    expect(weeks.every((m) => /^W\d+$/.test(m.label))).toBe(true);
    const wl = computeLayout(doc, { ...expandedView(doc), zoom: 'week' }, issues);
    expect(wl.yearMarks.map((m) => m.year)).toEqual([2027]);
    expect(computeLayout(doc, expandedView(doc), issues).yearMarks).toHaveLength(0);
    expect(at('month').map((m) => m.label)).toContain('November');
    expect(at('quarter').map((m) => m.label)).toContain('Q4 2026');
    // A financial year starting in April: Oct–Dec 2026 is Q3 of FY27.
    const fy = parse(`${SAMPLE_PLAN}\nyear starts Apr`);
    expect(at('quarter', fy).map((m) => m.label)).toContain('Q3 FY27');
  });

  it('leaves release freezes out of quarters', () => {
    const d = parse(`${SAMPLE_PLAN}\nfreeze "Holiday freeze" Dec 18 .. Jan 4`);
    const freezes = (zoom: 'day' | 'week' | 'month' | 'quarter') => computeLayout(d, { ...expandedView(d), zoom }, issuesOf(d)).freezes;
    expect(freezes('day')).toHaveLength(1);
    expect(freezes('month')).toHaveLength(1);
    expect(freezes('quarter')).toHaveLength(0);
  });

  it('shows days and quarters at the ends of the detail slider', () => {
    const at = (zoom: 'day' | 'quarter', d = doc) => computeLayout(d, { ...expandedView(d), zoom }, issuesOf(d));
    const days = at('day');
    // One column a day; the 1st of a month carries the month's name.
    expect(days.months.every((m) => m.w === days.months[1]!.w || m === days.months[0] || m === days.months[days.months.length - 1])).toBe(true);
    expect(days.months.map((m) => m.label)).toContain('Dec');
    expect(days.months.map((m) => m.label)).toContain('15');
    // Days, like weeks, give every phase its own row; quarters one line per goal.
    expect(days.rows.some((r) => r.kind === 'task')).toBe(true);
    const quarters = at('quarter');
    expect(quarters.months.map((m) => m.label).some((l) => /^Q\d 20\d\d$/.test(l))).toBe(true);
    expect(quarters.rows.every((r) => r.kind === 'vision' || r.kind === 'section')).toBe(true);
    expect(quarters.width).toBeLessThan(at('day').width);
    const fy = parse(`${SAMPLE_PLAN}\nyear starts Apr`);
    expect(at('quarter', fy).months.map((m) => m.label).some((l) => l.endsWith('FY27'))).toBe(true);
  });
});

describe('related work', () => {
  it('follows links all the way back and forward', () => {
    const l = computeLayout(doc, expandedView(doc), issues);
    const deps = l.deps.map((d) => [d.from, d.to] as const);
    // Pick something in the middle of a chain.
    const mid = deps.find(([, to]) => deps.some(([f]) => f === to))![1];
    const rel = relatedTo(l, mid);
    for (const [f, t] of deps) {
      if (t === mid) expect(rel.has(f)).toBe(true);
      if (f === mid) expect(rel.has(t)).toBe(true);
    }
    // Unlinked work stays out.
    const linked = new Set(deps.flat());
    expect(l.rows.flatMap((r) => r.segs).some((g) => g.kind === 'bar' && !g.itemIds.some((id) => linked.has(id)) && g.itemIds.some((id) => rel.has(id)))).toBe(false);
  });

  it('keeps what later work also waits on, but not what that waits on', () => {
    // beta → ga ← licences ← external; other → beta. Selecting beta keeps licences (ga waits on it too) bright.
    const dep = (from: string, to: string) => ({ from, to, blocked: false, d: '' });
    const l = { deps: [dep('beta', 'ga'), dep('licences', 'ga'), dep('external', 'licences'), dep('other', 'beta'), dep('spare', 'other')] } as unknown as ReturnType<typeof computeLayout>;
    const rel = relatedTo(l, 'beta');
    expect([...rel].sort()).toEqual(['beta', 'ga', 'licences', 'other', 'spare']);
    expect(rel.has('external')).toBe(false);
  });
});

describe('presentation layout', () => {
  it('leaves undecided ideas out of the charts', () => {
    const l = computeLayout(doc, { ...expandedView(doc), hideUndecided: true }, issues);
    expect(l.rows.some((r) => r.undecided)).toBe(false);
    expect(computeLayout(doc, expandedView(doc), issues).rows.some((r) => r.undecided)).toBe(true);
  });

  it('trims the chart to a window of time', () => {
    const full = computeLayout(doc, expandedView(doc), issues);
    const mid = full.start + Math.round((full.end - full.start) / 2);
    const l = computeLayout(doc, { ...expandedView(doc), window: { start: mid, end: full.end } }, issues);
    expect(l.start).toBe(mid);
    expect(l.width).toBeLessThan(full.width);
    for (const r of l.rows) for (const g of r.segs) if (g.kind === 'bar') expect(g.x).toBeGreaterThanOrEqual(0);
  });
});

describe('company layout', () => {
  it('shows plan headings from the plan text alone (exports, presentations), but not on a single goal', async () => {
    const { buildCompany, computeIssues: issuesOf, parse: p, parseSpace } = await import('@gantt/core');
    const space = parseSpace(SAMPLE_COMPANY['company.planspace']!);
    const c = buildCompany(space, space.teams.map((ref) => ({ ref, doc: p(SAMPLE_COMPANY[ref.path]!) })));
    const doc = p(c.text);
    const view = { zoom: 'month' as const, collapsed: {}, hiddenPhases: {}, company: true };
    expect(computeLayout(doc, view, issuesOf(doc)).rows.filter((r) => r.kind === 'section').map((r) => r.title)).toEqual(['Payments', 'Platform', 'Mobile', 'Data']);
    const one = computeLayout(doc, { ...view, onlyVision: doc.visions[0]!.id }, issuesOf(doc));
    expect(one.rows.some((r) => r.kind === 'section')).toBe(false);
  });

  it('puts each plan\'s goals under a heading with its name, which can be folded away', async () => {
    const { buildCompany, computeIssues: issuesOf, parse: p, parseSpace } = await import('@gantt/core');
    const space = parseSpace(SAMPLE_COMPANY['company.planspace']!);
    const c = buildCompany(space, space.teams.map((ref) => ({ ref, doc: p(SAMPLE_COMPANY[ref.path]!) })));
    const sections = c.plans.map((x) => ({ id: x.team, title: x.name, visionIds: x.visionIds }));
    const view = { zoom: 'month' as const, collapsed: {}, hiddenPhases: {}, company: true, sections };
    const l = computeLayout(c.doc, view, issuesOf(c.doc));
    const heads = l.rows.filter((r) => r.kind === 'section');
    expect(heads.map((r) => r.title)).toEqual(['Payments', 'Platform', 'Mobile', 'Data']);
    // Every goal sits after its own plan's heading and before the next one.
    let plan = '';
    for (const r of l.rows) {
      if (r.kind === 'section') plan = r.visionId.slice(5);
      if (r.kind === 'vision') expect(c.teamOfVision.get(r.visionId)).toBe(plan);
    }
    // Folded: the heading stays, with one summary timeline, and its goals are gone.
    const shut = computeLayout(c.doc, toggleGroup(view, 'plan:payments'), issuesOf(c.doc));
    const head = shut.rows.find((r) => r.key === 's:payments')!;
    expect(head.expanded).toBe(false);
    expect(head.segs.length).toBeGreaterThan(0);
    expect(shut.rows.some((r) => r.kind === 'vision' && c.teamOfVision.get(r.visionId) === 'payments')).toBe(false);
    expect(toggleGroup(toggleGroup(view, 'plan:payments'), 'plan:payments').collapsed['plan:payments']).toBe(false);
  });

  it('Collapse all folds the plan headings too, and Expand all keeps the ones folded by hand', async () => {
    const { buildCompany, computeIssues: issuesOf, parse: p, parseSpace } = await import('@gantt/core');
    const space = parseSpace(SAMPLE_COMPANY['company.planspace']!);
    const c = buildCompany(space, space.teams.map((ref) => ({ ref, doc: p(SAMPLE_COMPANY[ref.path]!) })));
    const sections = c.plans.map((x) => ({ id: x.team, title: x.name, visionIds: x.visionIds }));
    const view = { zoom: 'month' as const, collapsed: {}, hiddenPhases: {}, company: true, sections };
    const heads = (v: ViewState) => computeLayout(c.doc, v, issuesOf(c.doc)).rows.filter((r) => r.kind === 'section').map((r) => r.expanded);

    const byHand = toggleGroup(view, 'plan:mobile');
    const shut = setAllGroups(byHand, true);
    expect(heads(shut)).toEqual([false, false, false, false]);
    // Opened by hand after Collapse all.
    expect(heads(toggleGroup(shut, 'plan:payments'))).toEqual([true, false, false, false]);
    const open = setAllGroups(shut, false);
    expect(heads(open)).toEqual([true, true, false, true]);
    // A second Expand all, with everything else open, opens that one too.
    expect(heads(setAllGroups(open, false))).toEqual([true, true, true, true]);
  });

  it('one summary bar per initiative, links between initiatives only', async () => {
    const { buildCompany, computeIssues: issuesOf, parse: p, parseSpace } = await import('@gantt/core');
    const space = parseSpace(SAMPLE_COMPANY['company.planspace']!);
    const c = buildCompany(space, space.teams.map((ref) => ({ ref, doc: p(SAMPLE_COMPANY[ref.path]!) })));
    const view = { zoom: 'month' as const, collapsed: {}, hiddenPhases: {}, company: true };
    const l = computeLayout(c.doc, view, issuesOf(c.doc));
    const ini = l.rows.filter((r) => r.kind === 'initiative' && !r.undecided);
    expect(ini.every((r) => r.segs.some((s) => s.kind === 'pill' && s.pickId === `#${r.initiativeId}`))).toBe(true);
    expect(l.rows.some((r) => r.kind === 'task')).toBe(false);
    expect(l.deps.every((d) => d.from.startsWith('#') && d.from !== d.to)).toBe(true);
    expect(l.deps.some((d) => d.to === '#add-cards-to-wallets-from-the-app')).toBe(true);

    const focus = computeLayout(c.doc, { ...view, attention: true }, issuesOf(c.doc));
    const titles = focus.rows.map((r) => r.title);
    expect(titles).toContain('Add cards to wallets from the app');
    expect(titles).not.toContain('App redesign');
    expect(titles).not.toContain('Data');
  });
});

describe('done work', () => {
  // The sample plan with every item of its first initiative marked done.
  const first = sample.initiatives.find((i) => !i.maybe && i.items.length)!;
  const lines = new Set(first.items.filter((it) => !it.done).map((it) => it.line));
  const doc = parse(SAMPLE_PLAN.split('\n').map((l, n) => (lines.has(n) ? `${l}  done` : l)).join('\n'));
  const issues = computeIssues(doc);
  const view = { ...expandedView(doc), zoom: 'week' as const };
  const finished = doc.initiatives.filter((i) => !i.maybe && i.items.length && i.items.every((it) => it.done));
  const partly = doc.initiatives.filter((i) => i.items.some((it) => it.done) && i.items.some((it) => !it.done));
  const segsOf = (l: ReturnType<typeof computeLayout>) => l.rows.flatMap((r) => r.segs);

  it('hides finished initiatives and greys out done work in active ones', () => {
    expect(finished.length).toBeGreaterThan(0);
    expect(partly.length).toBeGreaterThan(0);
    const l = computeLayout(doc, view, issues);
    expect(l.doneLanes).toBe(finished.length);
    for (const ini of finished) expect(l.rows.some((r) => r.initiativeId === ini.id)).toBe(false);
    for (const ini of partly) expect(l.rows.some((r) => r.initiativeId === ini.id)).toBe(true);
    const doneIds = new Set(partly.flatMap((i) => i.items.filter((it) => it.done).map((it) => it.id)));
    const doneSegs = segsOf(l).filter((s) => (s.kind === 'bar' && s.itemIds.some((id) => doneIds.has(id))) || (s.kind === 'ms' && doneIds.has(s.itemId)));
    expect(doneSegs.length).toBeGreaterThan(0);
    expect(doneSegs.every((s) => (s.kind === 'bar' || s.kind === 'ms') && s.done && s.colors.fill === '#E4E4E7')).toBe(true);
  });

  it('shows finished initiatives with showDone', () => {
    const l = computeLayout(doc, { ...view, showDone: true }, issues);
    for (const ini of finished) expect(l.rows.some((r) => r.initiativeId === ini.id)).toBe(true);
  });
});

describe('fillLayout', () => {
  const l = computeLayout(doc, defaultView(doc), issues);
  it('adds whole months to fill the width and stretches the height', () => {
    const f = fillLayout(l, l.width + 400, 2000);
    expect(f.width).toBeGreaterThanOrEqual(l.width + 400);
    expect(f.months.length).toBeGreaterThan(l.months.length);
    expect(f.months.slice(0, l.months.length)).toEqual(l.months);
    expect(f.height).toBe(2000);
    expect(f.rows).toBe(l.rows);
  });
  it('leaves a layout that already fits alone', () => {
    const f = fillLayout(l, 100, 10);
    expect(f.width).toBe(l.width);
    expect(f.height).toBe(l.height);
  });
});

describe('plan view rows', () => {
  it('adds "Add initiative" under each open goal and "Add a goal" at the end, only when editable', () => {
    const view = { ...defaultView(doc), collapseByDefault: false, editable: true };
    const rows = computeLayout(doc, view, computeIssues(doc)).rows;
    const adds = rows.filter((r) => r.kind === 'add');
    // Every goal on the chart except the undecided one (a goal whose work is all finished is hidden, with its row).
    const shown = rows.filter((r) => r.kind === 'vision' && !r.undecided).map((r) => r.visionId);
    expect(shown.length).toBeGreaterThan(1);
    expect(adds.filter((r) => r.addTo).map((r) => r.addTo)).toEqual(shown);
    expect(adds[adds.length - 1]).toMatchObject({ addTo: null, title: 'Add a goal' });
    expect(computeLayout(doc, { ...view, editable: false }, computeIssues(doc)).rows.some((r) => r.kind === 'add')).toBe(false);
    expect(computeLayout(doc, { ...view, zoom: 'quarter' }, computeIssues(doc)).rows.some((r) => r.kind === 'add')).toBe(false);
  });

  it('asks for a first phase in an empty initiative', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# Goal\n## Empty\n');
    const row = computeLayout(d, { ...defaultView(d), collapseByDefault: false, editable: true }, []).rows.find((r) => r.kind === 'initiative')!;
    expect(row.segs).toEqual([expect.objectContaining({ kind: 'note', text: 'Double-click in this row to add a phase' })]);
  });
});

describe('links in collapsed groups', () => {
  it('draws no link to or from a collapsed group', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# One\n## A\nbuild Jan 4 .. Jan 29  a1\nbuild Feb 1 .. Feb 26  a2  after a1\n\n# Two\n## B\nbuild Mar 1 .. Mar 26  b1  after a2\nbuild Apr 1 .. Apr 23  b2  after b1\n');
    const links = (collapsed: Record<string, boolean>) => computeLayout(d, { ...defaultView(d), collapseByDefault: false, collapsed }, []).deps.map((x) => `${x.from}>${x.to}`);
    expect(links({})).toEqual(['a1>a2', 'a2>b1', 'b1>b2']);
    expect(links({ one: true })).toEqual(['b1>b2']);
    expect(links({ one: true, two: true })).toEqual([]);
  });
});

describe('collapsed groups', () => {
  it('break the bar where work pauses for more than a week', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# One\n## A\nbuild Jan 4 .. Jan 29\nbuild Feb 1 .. Feb 26\nbuild Apr 5 .. Apr 30\n');
    const row = computeLayout(d, { ...defaultView(d), collapseByDefault: true }, []).rows[0]!;
    const bars = row.segs.filter((g) => g.kind === 'bar');
    expect(bars).toHaveLength(2);
  });

  it('always puts Undecided last', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# Ideas\n## c  maybe\n\n# One\n## a\nbuild Jan 4 .. Feb 1\n');
    const goals = computeLayout(d, defaultView(d), []).rows.filter((r) => r.kind === 'vision').map((r) => r.title);
    expect(goals).toEqual(['One', 'Ideas']);
  });

  it('finds everything a piece of work waits on, and nothing that waits on it', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## Enabler\nbuild Jan 4 .. Jan 29  a\nwait Feb 1 .. Feb 12  b  after a\n## Launch\nbeta Feb 15 .. Mar 12  c  after b\n## Later\nbuild Mar 15 .. Apr 2  e  after c\n## Other\nbuild Jan 4 .. Feb 1  x\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    expect([...upstreamOf(l, ['c'])].sort()).toEqual(['a', 'b', 'c']);
  });

  it('puts a pinned phase on its line, and the rest around it', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbeta Jan 4 .. Feb 26  b\nwait Jan 11 .. Jan 29  w  lane 3\nbuild Mar 1 .. Mar 26  c\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const row = l.rows.find((r) => r.kind === 'initiative')!;
    const line = (id: string) => Math.round((l.itemY.get(id)! - row.y - 18) / 28) + 1;
    expect([line('b'), line('w'), line('c')]).toEqual([1, 3, 1]);
    expect(row.lanes!.count).toBe(3);
  });

  it('moves a pinned phase down a line when its line is already taken there, instead of drawing it over', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbeta Jan 4 .. Feb 26  b  lane 2\nwait Jan 11 .. Jan 29  w  lane 2\nbuild Jan 18 .. Feb 5  c  lane 2\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const row = l.rows.find((r) => r.kind === 'initiative')!;
    const line = (id: string) => Math.round((l.itemY.get(id)! - row.y - 18) / 28) + 1;
    expect([line('b'), line('w'), line('c')]).toEqual([2, 3, 4]);
  });

  it('keeps lines added by hand, even empty ones, and says which are empty', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I  lanes 4\nbeta Jan 4 .. Feb 26  b  lane 1\nbuild Mar 1 .. Mar 26  c  lane 3\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const row = l.rows.find((r) => r.kind === 'initiative')!;
    expect(row.lanes).toMatchObject({ count: 4, used: [true, false, true, false], placed: { b: 0, c: 2 } });
    expect(row.h).toBe(36 + 3 * 28);
  });

  it('joins bars that touch, and caps a bar with the launch at its end', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 31  a\nbeta Feb 1 .. Feb 28  b  after a\nga Mar 1  c  after b\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const segs = l.rows.find((r) => r.kind === 'initiative')!.segs;
    const bars = segs.filter((g) => g.kind === 'bar') as Array<Extract<typeof segs[number], { kind: 'bar' }>>;
    expect(bars.map((b) => b.ends)).toEqual([{ l: true, r: false }, { l: false, r: false }]);
    const ms = segs.find((g) => g.kind === 'ms') as Extract<typeof segs[number], { kind: 'ms' }>;
    expect(ms.cx).toBe(bars[1]!.x + bars[1]!.w);
    // No lines across the seams, but the links still count: selecting one highlights its neighbours.
    expect(l.deps.filter((x) => !x.touching)).toEqual([]);
    expect(relatedTo(l, 'b')).toEqual(new Set(['a', 'b', 'c']));
  });

  it('marks the seam where joined neighbours depend on each other', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 31  a\nbeta Feb 1 .. Feb 28  b  after a\nga Mar 1  c  after b\n## J\nbuild Jan 4 .. Jan 31  p\nbeta Feb 1 .. Feb 28  q\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const linked = l.rows.filter((r) => r.kind === 'initiative').flatMap((r) => r.segs)
      .filter((g) => (g.kind === 'bar' || g.kind === 'ms') && g.linked)
      .map((g) => (g.kind === 'bar' ? g.itemIds[0] : g.kind === 'ms' ? g.itemId : ''));
    expect(linked).toEqual(['b', 'c']);
  });

  it('joins a launch just after the end of a bar on another line at its top corner', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbeta Jan 4 .. Feb 26  b\n## J\nga Mar 1  g  after b\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const dep = l.deps.find((x) => x.to === 'g')!;
    // Along the bar's line, one rounded corner, then straight down.
    expect(dep.d).toMatch(/^M[\d.]+ ([\d.]+) L[\d.]+ \1 Q[\d. ]+ L[\d.]+ [\d.]+$/);
    const end = Number(/ ([\d.]+)$/.exec(dep.d)![1]);
    expect(end).toBeLessThan(l.itemY.get('g')!);
    expect(end).toBeGreaterThan(l.itemY.get('b')!);
  });

  it('joins two launches on the same date with a straight line between their corners', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nga Mar 1  a\n## J\nga Mar 1  g  after a\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const dep = l.deps.find((x) => x.to === 'g')!;
    const m = /^M([\d.]+) ([\d.]+) L\1 ([\d.]+)$/.exec(dep.d)!;
    expect(Number(m[2])).toBeGreaterThan(l.itemY.get('a')!);
    expect(Number(m[3])).toBeLessThan(l.itemY.get('g')!);
  });

  it('from a launch to later work on another line: straight out of its right corner (its label sits above), then down into the work', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nga Feb 1  a\n## J\nbuild Mar 1 .. Mar 26  g  after a\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const dep = l.deps.find((x) => x.to === 'g')!;
    // Straight along from the right corner, one rounded corner, then down onto the work.
    expect(dep.d).toMatch(/^M[\d.]+ ([\d.]+) L[\d.]+ \1 Q[\d. ]+ L[\d.]+ [\d.]+$/);
  });

  it('two launches a few pixels apart (one at the end of its bar) are joined by one straight line', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 31  b\nga Feb 1  a  after b\n## J\nga Feb 1  g  after a\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const dep = l.deps.find((x) => x.to === 'g')!;
    expect(dep.d).toMatch(/^M([\d.]+) [\d.]+ L\1 [\d.]+$/);
  });

  it('lines into the same work arrive together, each with an arrowhead pointing into it', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 29  a\n## J\nbuild Jan 4 .. Feb 5  b\n## K\nbuild Jan 4 .. Jan 22  c\n## L\nbeta Feb 15 .. Mar 12  t  after a b c\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const into = l.deps.filter((x) => x.to === 't');
    expect(into).toHaveLength(3);
    // One way in for all three: the same end point, heading the same way.
    const ends = new Set(into.map((x) => `${x.end!.x},${x.end!.y},${x.end!.dx},${x.end!.dy}`));
    expect(ends.size).toBe(1);
    for (const x of into) expect(x.d.endsWith(`${x.end!.x} ${x.end!.y}`)).toBe(true);
  });

  it('a line coming in from the side turns towards the work early enough to leave room for its arrowhead', () => {
    // Like the Graph API build: it feeds the next phase on its own line and two that start right after it, below.
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 15  g\nbuild Jan 16 .. Jan 31  w  after g\nbuild Jan 16 .. Jan 31  i  lane 2  after g\nbuild Jan 16 .. Jan 31  a  lane 3  after g\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    for (const id of ['i', 'a']) {
      // The last corner, then the straight stretch the arrowhead sits on.
      const m = /Q[\d.]+ [\d.]+ ([\d.]+) ([\d.]+) L([\d.]+) ([\d.]+)$/.exec(l.deps.find((x) => x.to === id)!.d)!;
      expect(Number(m[2])).toBe(Number(m[4]));
      expect(Number(m[3]) - Number(m[1])).toBeGreaterThanOrEqual(12);
    }
  });

  it('a line coming down into a launch turns down early enough to leave room for its arrowhead', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbeta Jan 4 .. Jan 29  b\n## J\nga Feb 1  g  after b\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const m = /Q[\d.]+ [\d.]+ ([\d.]+) ([\d.]+) L([\d.]+) ([\d.]+)$/.exec(l.deps.find((x) => x.to === 'g')!.d);
    // Either it comes in from the side, or the vertical stretch into the corner is long enough for the arrow.
    if (m && Number(m[1]) === Number(m[3])) expect(Math.abs(Number(m[4]) - Number(m[2]))).toBeGreaterThanOrEqual(10);
  });

  it('each side of a phase has one connection point: lines leaving through the same side start together', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 15  g\n## J\nbuild Feb 1 .. Feb 20  x  after g\n## K\nbuild Feb 8 .. Feb 28  y  after g\n## L\nbuild Feb 15 .. Mar 5  z  after g\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const starts = l.deps.filter((x) => x.from === 'g').map((x) => /^M([\d.]+ [\d.]+)/.exec(x.d)![1]!);
    expect(starts).toHaveLength(3);
    // Every line leaves from one of g's four points: the middle of each end, near the start on top, near the end below.
    const row = l.rows.find((r) => r.segs.some((x) => x.kind === 'bar' && x.itemIds.includes('g')))!;
    const bar = row.segs.find((x) => x.kind === 'bar' && x.itemIds.includes('g')) as Extract<Seg, { kind: 'bar' }>;
    const top = row.y + bar.top, cy = top + bar.h / 2, inset = Math.min(18, bar.w / 2);
    const points = new Set([[bar.x, cy], [bar.x + bar.w, cy], [bar.x + inset, top], [bar.x + bar.w - inset, top + bar.h]].map(([x, y]) => `${x} ${y}`));
    for (const p of starts) expect(points.has(p)).toBe(true);
    expect(new Set(starts).size).toBeLessThan(starts.length);
  });

  it('two launches a few pixels apart stay joined by a straight line when the lower one has other inputs too', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 31  b\nga Feb 1  a  after b\n## J\nbuild Jan 4 .. Jan 20  o\nga Feb 1  g  after a o\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    expect(l.deps.find((x) => x.from === 'a' && x.to === 'g')!.d).toMatch(/^M([\d.]+) [\d.]+ L\1 [\d.]+$/);
  });

  it('a line from a launch on the end of a bar never runs back through that bar', () => {
    // Like the Android app-store submission: a launch on the end of its build, feeding a beta two lines up.
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbeta Feb 1 .. Feb 28  t  after m\n## J\nbuild Jan 4 .. Jan 10  x\n## K\nbuild Jan 11 .. Jan 31  a\nsubmit Feb 1  m  after a\n'.replace('submit', 'ga'));
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const row = l.rows.find((r) => r.segs.some((g) => g.kind === 'bar' && g.itemIds.includes('a')))!;
    const bar = row.segs.find((g) => g.kind === 'bar' && g.itemIds.includes('a')) as Extract<Seg, { kind: 'bar' }>;
    const box = { x: bar.x, y: row.y + bar.top, w: bar.w, h: bar.h };
    const pts = [...l.deps.find((x) => x.to === 't')!.d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!;
      const through = Math.min(ax, bx) < box.x + box.w - 2 && Math.max(ax, bx) > box.x + 2 && Math.min(ay, by) < box.y + box.h - 2 && Math.max(ay, by) > box.y + 2;
      expect(through).toBe(false);
    }
  });

  it('a launch that feeds later work makes room before its label, and its line can leave from its right corner', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 20  b\nga Jan 21  m  after b\n## J\nbuild Feb 15 .. Mar 5  t  after m\n## K\nga Jan 21  n\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const seg = (id: string) => l.rows.flatMap((r) => r.segs.map((g) => ({ g, r }))).find(({ g }) => g.kind === 'ms' && g.itemId === id)!;
    const m = seg('m'), n = seg('n');
    // m feeds t: its label sits further from its diamond than n's, which feeds nothing.
    expect((m.g as Extract<Seg, { kind: 'ms' }>).lead).toBeGreaterThan(0);
    expect((n.g as Extract<Seg, { kind: 'ms' }>).lead).toBeUndefined();
    const ms = m.g as Extract<Seg, { kind: 'ms' }>;
    const start = /^M([\d.]+) ([\d.]+)/.exec(l.deps.find((x) => x.from === 'm')!.d)!;
    expect(Number(start[1])).toBeCloseTo(ms.cx + Math.round(ms.size * 0.72), 0);
    expect(Number(start[2])).toBe(m.r.y + ms.cy);
  });

  it('launches on the same date line up, whether or not one sits on the end of a bar', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbeta Jan 4 .. Jan 31  b\nga Feb 1  a  after b\n## J\nga Feb 1  g\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    const cx = (id: string) => (l.rows.flatMap((r) => r.segs).find((x) => x.kind === 'ms' && x.itemId === id) as Extract<Seg, { kind: 'ms' }>).cx;
    expect(cx('a')).toBe(cx('g'));
  });

  it('a selection shows only the picked phases and launches, their rows, and their own months', () => {
    const d = parse('plan "A"\nrange Jan 2027 .. Dec 2027\n\n# G\n## I\nbuild Mar 1 .. Mar 20  a\nga Apr 2  b  after a\n## J\nbuild Jan 4 .. Jan 20  c\n# H\n## K\nbeta Sep 1 .. Sep 30  d\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false, onlyItems: ['a', 'b'] }, []);
    const ids = l.rows.flatMap((r) => r.segs.flatMap((g) => (g.kind === 'bar' ? g.itemIds : g.kind === 'ms' ? [g.itemId] : [])));
    expect(new Set(ids)).toEqual(new Set(['a', 'b']));
    expect(l.rows.map((r) => r.title)).toEqual(['G', 'I']);
    expect(l.months.map((m) => m.label)).toEqual(['March', 'April', 'May']);
    expect(l.deps.map((x) => `${x.from}>${x.to}`)).toEqual(['a>b']);
  });

  it('dependency lines are straight pieces with rounded corners, and go round work in the way', () => {
    // a ends where c begins on the line below, but b sits on that line in between: the line must not cross b.
    const d = parse('plan "A"\nrange Jan 2027 .. Jun 2027\n\n# G\n## I\nbuild Jan 4 .. Jan 29  a\n## J\nbeta Feb 1 .. Mar 12  b\n## K\nga Mar 1  c  after a\n');
    const l = computeLayout(d, { ...defaultView(d), collapseByDefault: false }, []);
    for (const dep of l.deps) expect(dep.d).not.toMatch(/[CHV]/);
    const dep = l.deps.find((x) => x.to === 'c')!;
    const row = l.rows.find((r) => r.segs.some((g) => g.kind === 'bar' && g.itemIds.includes('b')))!;
    const bar = row.segs.find((g) => g.kind === 'bar' && g.itemIds.includes('b')) as Extract<Seg, { kind: 'bar' }>;
    const box = { x: bar.x, y: row.y + bar.top, w: bar.w, h: bar.h };
    const pts = [...dep.d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!;
      const crosses = Math.min(ax, bx) < box.x + box.w && Math.max(ax, bx) > box.x && Math.min(ay, by) < box.y + box.h && Math.max(ay, by) > box.y;
      expect(crosses).toBe(false);
    }
  });
});

describe('fitLabel', () => {
  it('shows an ellipsis when a bar is too narrow for any of its name', () => {
    expect(fitLabel('Requesting cards API', 200)).toBe('Requesting cards API');
    expect(fitLabel('Requesting cards API', 60)).toMatch(/^Req.*…$/);
    expect(fitLabel('Requesting cards API', 26)).toBe('…');
    expect(fitLabel('Requesting cards API', 10)).toBe('');
    expect(fitLabel('', 26)).toBe('');
  });
});

describe('quarter milestone names', () => {
  const plan = (second: string) => parse(`plan "Cards"
range Oct 2026 .. Jun 2027
today 2026-11-27
process "P"
phase build "Build" blue solid
phase ga "General availability" green milestone

# Cards
## Company cards
build Oct 1 .. Dec 10
ga Dec 15
## Employee cards
build Nov 1 .. Feb 10
ga ${second}
`);
  const labels = (d: ReturnType<typeof parse>, scale = 1) => computeLayout(d, { ...defaultView(d), zoom: 'quarter', scale }, computeIssues(d))
    .rows.find((r) => r.key === 'v:cards')!.segs.flatMap((s) => (s.kind === 'ms' ? [s.showLabel ? s.label : null] : []));

  it('cut a name that would run into the next one down to its date', () => {
    for (const scale of [1, 1.4]) {
      expect(labels(plan('Feb 22'), scale)).toEqual(['Dec 15', 'Employee cards General availability · Feb 22']);
    }
  });
  it('leave the label out when even the date does not fit', () => {
    expect(labels(plan('Dec 20'))).toEqual([null, 'Employee cards General availability · Dec 20']);
  });
});

describe('agreed dates', () => {
  type Ms = Extract<Seg, { kind: 'ms' }>;
  const segsOf = (d: ReturnType<typeof parse>, zoom: 'month' | 'quarter' = 'month') => computeLayout(d, { ...expandedView(d), zoom }, computeIssues(d)).rows.flatMap((r) => r.segs);
  const msOf = (d: ReturnType<typeof parse>, id: string, zoom: 'month' | 'quarter' = 'month') => segsOf(d, zoom).find((g) => g.kind === 'ms' && g.itemId === id) as Ms;

  it('an agreed date that something runs into is drawn amber and says it is at risk', () => {
    const d = parse('plan "A"\ntoday 2026-11-27\n# V\n## One\nbuild Dec 1 .. Jan 20 b\nga Jan 10 g after b fixed');
    for (const zoom of ['month', 'quarter'] as const) {
      const g = msOf(d, 'g', zoom);
      expect(g.fixed).toBe(true);
      expect(g.colors.border).toBe('#F59E0B');
      expect(g.tip).toContain('agreed date at risk');
      expect(g.tip).not.toContain('agreed by all stakeholders');
    }
  });

  it('an agreed date that waits on blocked work, however far back, is drawn red', () => {
    const d = parse('plan "A"\ntoday 2026-11-27\n# V\n## One  blocked "why"\nbuild Dec 1 +2w b\n## Two\nbuild Jan 4 +2w c after b\nga Feb 20 g after c fixed');
    const g = msOf(d, 'g');
    expect(g.colors.border).toBe('#DC2626');
    expect(g.tip).toContain('agreed date at risk');
    expect(g.tip).toContain('waiting on One, which is blocked');
    // Even folded into a quiet grey summary, it keeps its colour.
    const shut = computeLayout(d, defaultView(d), computeIssues(d)).rows.flatMap((r) => r.segs);
    expect(shut.find((s) => s.kind === 'ms' && s.itemId === 'g')).toMatchObject({ neutral: false });
  });

  it('a safe agreed date still reads as agreed by all stakeholders', () => {
    const d = parse('plan "A"\ntoday 2026-11-27\n# V\n## One\nbuild Dec 1 +2w b\nga Jan 10 g after b fixed');
    expect(msOf(d, 'g').tip).toContain('agreed by all stakeholders');
    expect(msOf(d, 'g').colors.border).not.toBe('#F59E0B');
  });

  it('is drawn on top of a goal on the same day, and keeps its label', () => {
    const d = parse('plan "A"\ntoday 2026-11-27\n# V\n## One\nga Jan 10 fixed-ga fixed\nga Jan 10 goal-ga');
    for (const zoom of ['month', 'quarter'] as const) {
      const ms = segsOf(d, zoom).filter((g): g is Ms => g.kind === 'ms');
      expect(ms.map((g) => g.itemId)).toEqual(['goal-ga', 'fixed-ga']);
      // On one line (quarters) the agreed date's label wins; in months the two get a line each.
      if (zoom === 'quarter') expect(ms.filter((g) => g.showLabel).map((g) => g.itemId)).toEqual(['fixed-ga']);
      else expect(ms[0]!.cy).not.toBe(ms[1]!.cy);
    }
  });
});

describe('milestone labels', () => {
  type Ms = Extract<Seg, { kind: 'ms' }>;
  const row = (src: string, zoom: 'month' | 'quarter' = 'month', key = 'i:one') => {
    const d = parse(src);
    return computeLayout(d, { ...expandedView(d), zoom }, computeIssues(d)).rows.find((r) => r.key === key)!;
  };
  /** Where each drawn launch label runs, as msRight measures it. */
  const boxes = (segs: Seg[]) => segs.flatMap((g) => (g.kind === 'ms' && g.showLabel ? [{ y: g.cy, a: g.cx + g.size / 2, b: msRight(g) }] : []));

  it('names a launch when there is room, in months and quarters', () => {
    const src = 'plan "A"\ntoday 2026-11-27\n# V\n## One\nbuild Dec 1 +2w b\nga Jan 10 g after b "Public launch"';
    expect((row(src).segs.find((g) => g.kind === 'ms') as Ms).label).toBe('Public launch · Jan 10');
    expect((row(src, 'quarter', 'v:v').segs.find((g) => g.kind === 'ms') as Ms).label).toBe('Public launch · Jan 10');
  });

  it('never overprints another launch\'s label or a bar on the same line', () => {
    const r = row('plan "A"\ntoday 2026-03-01\nlanes one\n# V\n## One\nga Apr 26 a\nga May 1 b\nbuild May 3 .. May 30 c\nga Jun 2 d');
    const labels = boxes(r.segs);
    for (const x of labels) for (const y of labels) if (x !== y && Math.abs(x.y - y.y) < 10) expect(x.b <= y.a || y.b <= x.a).toBe(true);
    for (const x of labels) {
      for (const bar of r.segs) if (bar.kind === 'bar' && Math.abs(bar.top + bar.h / 2 - x.y) < 10) expect(x.b <= bar.x || bar.x + bar.w <= x.a).toBe(true);
    }
    // The two crowded goals give up their labels; the last launch has the whole space after it.
    const shown = r.segs.flatMap((g) => (g.kind === 'ms' && g.showLabel ? [g.label] : []));
    expect(shown).toEqual(['GA · Jun 2']);
  });

  it('always labels an agreed date, taking the room from a goal next to it', () => {
    const r = row('plan "A"\ntoday 2026-03-01\nlanes one\n# V\n## One\nga Apr 26 a\nga Apr 28 b fixed\nbuild May 20 .. May 30 c');
    const ms = r.segs.filter((g): g is Ms => g.kind === 'ms');
    expect(ms.find((g) => g.itemId === 'b')?.showLabel).toBe(true);
    expect(ms.find((g) => g.itemId === 'a')?.showLabel).toBe(false);
  });

  it('keeps an agreed date\'s label even with no room, clearing the bar under it', () => {
    const colors = { fill: '#fff', border: '#000', text: '#000', soft: '#fff' };
    const bar: Seg = { kind: 'bar', x: 20, w: 100, top: 7, h: 22, itemIds: ['x'], label: 'Build', tip: '', colors, style: 'solid', soft: false, fixed: false, done: false, comments: 0, compact: false };
    const fixed: Seg = { kind: 'ms', cx: 10, cy: 18, size: 12, itemId: 'm', label: 'Jan 1', labels: ['GA · Jan 1', 'Jan 1'], tip: '', colors, tentative: false, fixed: true, done: false, showLabel: true };
    const out = placeLabels([bar, fixed]);
    expect(out.find((g) => g.kind === 'ms')).toMatchObject({ showLabel: true, label: 'Jan 1' });
    expect(out.find((g) => g.kind === 'bar')).toMatchObject({ label: '' });
    // What it was given is left alone.
    expect(bar.label).toBe('Build');
  });
});

describe('today label', () => {
  it('stays inside the chart at either edge', () => {
    expect(todayLabelLeft(2, 1000)).toBe(0);
    expect(todayLabelLeft(500, 1000)).toBe(482);
    expect(todayLabelLeft(998, 1000)).toBe(964);
  });
});

describe('quarters and a fixed range', () => {
  it('fill the screen only to the end of the range\'s last quarter', () => {
    const d = parse('plan "A"\nrange Dec 2026 .. Dec 2027\ntoday 2026-12-01\n# V\n## One\nbuild Jan 4 +2w');
    const l = computeLayout(d, { ...defaultView(d), zoom: 'quarter' }, computeIssues(d));
    const f = fillLayout(l, l.width + 2000, 100);
    expect(f.months.at(-1)?.label).toBe('Q4 2027');
    expect(f.width).toBeLessThan(l.width + 2000);
    // Without a range, quarters still fill the screen.
    const free = parse('plan "A"\ntoday 2026-12-01\n# V\n## One\nbuild Jan 4 +2w');
    const lf = computeLayout(free, { ...defaultView(free), zoom: 'quarter' }, computeIssues(free));
    expect(fillLayout(lf, lf.width + 2000, 100).width).toBeGreaterThanOrEqual(lf.width + 2000);
  });
});

describe('company weeks', () => {
  it('give overlapping phases their own lanes', () => {
    const d = parse('plan "A"\ntoday 2026-11-27\n# V\n## One\nbuild Dec 1 +4w a\nbeta Dec 10 +4w b\nga Feb 1 c after a');
    const l = computeLayout(d, { ...expandedView(d), zoom: 'week', company: true }, computeIssues(d));
    const r = l.rows.find((x) => x.key === 'i:one')!;
    const bars = r.segs.filter((g): g is Extract<Seg, { kind: 'bar' }> => g.kind === 'bar');
    expect(bars.length).toBe(2);
    for (const a of bars) for (const b of bars) if (a !== b && a.top === b.top) expect(a.x + a.w <= b.x || b.x + b.w <= a.x).toBe(true);
    expect(r.h).toBeGreaterThan(l.rowH.task);
    expect(l.itemY.get('a')).not.toBe(l.itemY.get('b'));
  });
});

describe('summary bar colours', () => {
  it('follow health', () => {
    expect(pillColors('risk', lightTheme)).toEqual({ fill: lightTheme.riskSoft, stroke: lightTheme.risk });
    expect(pillColors('watch', lightTheme).stroke).toBe(lightTheme.watch);
    expect(pillColors('ok', lightTheme).stroke).toBe(lightTheme.ok);
    expect(pillColors('done', lightTheme).fill).toBe(lightTheme.line);
  });
});

describe('placeCard', () => {
  const view = { x: 0, y: 0, w: 1000, h: 800 };
  const bounds = { w: 1000, h: 800 };
  const target = { x: 300, y: 300, w: 100, h: 20 };
  const size = { w: 200, h: 150 };
  const hits = (p: { x: number; y: number }, b: { x: number; y: number; w: number; h: number }) =>
    p.x < b.x + b.w && p.x + size.w > b.x && p.y < b.y + b.h && p.y + size.h > b.y;

  it('goes under its target when nothing is in the way', () => {
    expect(placeCard(target, size, [], view, bounds)).toEqual({ x: 300, y: 328 });
  });

  it('moves off linked work under its target', () => {
    const linked = { x: 280, y: 360, w: 160, h: 20, weight: 8 };
    const p = placeCard(target, size, [linked], view, bounds);
    expect(hits(p, linked)).toBe(false);
    expect(hits(p, target)).toBe(false);
  });

  it('stays on screen', () => {
    const p = placeCard({ x: 950, y: 760, w: 40, h: 20 }, size, [], view, bounds);
    expect(p.x + size.w).toBeLessThanOrEqual(1000);
    expect(p.y + size.h).toBeLessThanOrEqual(800);
  });
});

describe('release freezes', () => {
  const text = `plan "F"\nrange Nov 2026 .. Apr 2027\ntoday 2026-12-01\nphase build "Build" blue solid required\nphase ga "GA" green milestone required\nfreeze "Holiday freeze" Dec 18 .. Jan 4\n# One\nfreeze "Partner blackout" Mar 22 .. Apr 2\n## A\nbuild Dec 1 .. Feb 1\nga Dec 22 a-ga\n# Two\n## B\nga Mar 29 b-ga\n`;
  const d = parse(text);
  const layout = computeLayout(d, expandedView(d), computeIssues(d));

  it('runs a freeze for everyone the full height, and a goal’s only over its rows', () => {
    const [all, goal] = layout.freezes;
    expect(all!.top).toBe(0);
    expect(all!.h).toBe(layout.height);
    const one = layout.rows.filter((r) => r.visionId === 'one');
    expect(goal!.top).toBeGreaterThanOrEqual(one[0]!.y);
    expect(goal!.top + goal!.h).toBeLessThanOrEqual(one[one.length - 1]!.y + one[one.length - 1]!.h);
  });

  it('wraps a name that is too long for the band', () => {
    expect(layout.freezes[0]!.lines).toEqual(['Holiday', 'freeze']);
  });

  it('never puts a freeze’s name on the work under it', () => {
    for (const f of layout.freezes) {
      const { y, h, hitX, hitW } = f.label;
      for (const r of layout.rows) for (const g of r.segs) {
        if (g.kind !== 'bar' && g.kind !== 'ms') continue;
        const [a, b, t, u] = g.kind === 'bar' ? [g.x, g.x + g.w, r.y + g.top, r.y + g.top + g.h] : [g.cx - g.size / 2, g.cx + g.size / 2, r.y + g.cy - g.size / 2, r.y + g.cy + g.size / 2];
        expect(a < hitX + hitW && b > hitX && t < y + h && u > y).toBe(false);
      }
    }
  });

  it('gives the name a strip below the rows when every row under it is busy', () => {
    const busy = parse(`plan "F"\nrange Nov 2026 .. Apr 2027\ntoday 2026-12-01\nphase build "Build" blue solid required\nfreeze "Freeze" Jan 5 .. Jan 20\n## A\nbuild Dec 1 .. Feb 1\n`);
    const l = computeLayout(busy, { ...defaultView(busy), zoom: 'month' }, computeIssues(busy));
    expect(l.rows.every((r) => r.segs.length > 0)).toBe(true);
    const last = l.rows[l.rows.length - 1]!;
    expect(l.freezes[0]!.label.y).toBeGreaterThanOrEqual(last.y + last.h);
    expect(l.freezes[0]!.h).toBe(l.height);
  });

  it('rings only the launches in a freeze for their goal', () => {
    const ms = layout.rows.flatMap((r) => r.segs).filter((g): g is Extract<Seg, { kind: 'ms' }> => g.kind === 'ms');
    expect(ms.filter((g) => g.frozen).map((g) => g.itemId)).toEqual(['a-ga']);
  });
});

describe('what a freeze stops, on the chart', () => {
  const text = `plan "F"\nrange Nov 2026 .. Apr 2027\ntoday 2026-12-01\nphase build "Build" blue solid required\nphase ga "GA" green milestone required\nfreeze "Holiday freeze" Dec 18 .. Jan 4 stops build\n# One\n## A\nbuild Dec 1 .. Feb 1 a-build\nga Dec 22 a-ga\n`;
  const d = parse(text);
  const layout = computeLayout(d, expandedView(d), computeIssues(d));
  it('outlines the bars it stops, and leaves launches it lets through alone', () => {
    const segs = layout.rows.flatMap((r) => r.segs);
    expect(segs.filter((g) => g.kind === 'bar' && g.frozen).flatMap((g) => (g.kind === 'bar' ? g.itemIds : []))).toContain('a-build');
    expect(segs.some((g) => g.kind === 'ms' && g.frozen)).toBe(false);
    expect(layout.freezes[0]!.line).toBe(5);
  });
});

describe('links between goals', () => {
  const plan = (rows: number) => `plan "F"\nrange Nov 2026 .. Apr 2027\ntoday 2026-12-01\nphase build "Build" blue solid required\nfreeze "Holiday" Dec 18 .. Jan 4\n# One\n## A\nbuild Dec 6 .. Dec 15 a1\n${Array.from({ length: rows }, (_, i) => `## F${i}\nbuild Dec 1 .. Dec 20\n`).join('')}# Two\n## B\nbuild Jan 25 .. Feb 20 after a1\n`;
  const farOf = (rows: number) => {
    const d = parse(plan(rows));
    return computeLayout(d, { ...setAllGroups(defaultView(d), false), zoom: 'month' }, computeIssues(d)).deps[0]!.far;
  };
  it('draws a short link across goals (and a freeze) as a line', () => expect(farOf(2)).toBeUndefined());
  it('turns a long one into chips', () => expect(farOf(16)).toBeDefined());
});

describe('launches that happen when ready', () => {
  const HEAD = `plan "P"\ntoday 2026-12-02\nphase build "Build" blue solid required\nphase ga "GA" green milestone required\n`;
  const segsOf = (src: string) => {
    const d = parse(src);
    const l = computeLayout(d, { ...expandedView(d), zoom: 'month' }, computeIssues(d));
    return l.rows.flatMap((r) => r.segs);
  };

  it('meets the end of the bar it waits on', () => {
    const segs = segsOf(`${HEAD}# G\n## A\nbuild Dec 7 .. Dec 18 a-build\nga when ready a-ga after a-build\n`);
    const bar = segs.find((g) => g.kind === 'bar' && g.itemIds.includes('a-build'));
    const ms = segs.find((g) => g.kind === 'ms' && g.itemId === 'a-ga');
    expect(bar && ms && bar.kind === 'bar' && ms.kind === 'ms').toBe(true);
    if (bar?.kind !== 'bar' || ms?.kind !== 'ms') return;
    expect(ms.cx).toBe(bar.x + bar.w);
  });

  it('a dated launch on the same day stays at the start of its day', () => {
    const segs = segsOf(`${HEAD}# G\n## A\nbuild Dec 7 .. Dec 18 a-build\nga Dec 18 a-ga after a-build\n`);
    const bar = segs.find((g) => g.kind === 'bar' && g.itemIds.includes('a-build'));
    const ms = segs.find((g) => g.kind === 'ms' && g.itemId === 'a-ga');
    if (bar?.kind !== 'bar' || ms?.kind !== 'ms') throw new Error('missing marks');
    expect(ms.cx).toBeLessThan(bar.x + bar.w);
  });
});

describe('links to finished work', () => {
  it('keeps them, for what is related, but draws none', () => {
    const d = parse(`plan "x"\ntoday 2026-12-15\n\n# G\n\n## I  lanes 2\nspike  Nov 2 .. Nov 20  a  lane 1  done\nbuild  Dec 1 .. Dec 20  b  lane 2  after a\nbeta   Jan 4 .. Jan 29  c  lane 1  after b\n`);
    const l = computeLayout(d, expandedView(d), computeIssues(d));
    const ab = l.deps.find((x) => x.from === 'a' && x.to === 'b')!;
    expect(ab.hidden).toBe(true);
    expect(ab.d).toBe('');
    const bc = l.deps.find((x) => x.from === 'b' && x.to === 'c')!;
    expect(bc.hidden).toBeFalsy();
    expect(bc.d).not.toBe('');
  });
});

describe('archived goals', () => {
  it('leave the chart until finished work is shown', () => {
    const t = 'plan "P"\nrange Nov 2026 .. Mar 2027\ntoday Dec 7 2026\n\n# Billing  archived\n## Deposits\nbuild Nov 2 .. Nov 20  bill  done\n\n# Cards\n## Company cards\nbuild Dec 1 .. Jan 10  cc\n';
    const d = parse(t);
    const goals = (v: ViewState) => computeLayout(d, v, []).rows.filter((r) => r.kind === 'vision').map((r) => r.title);
    expect(goals(expandedView(d))).toEqual(['Cards']);
    expect(goals({ ...expandedView(d), showDone: true })).toEqual(['Billing', 'Cards']);
  });
});
