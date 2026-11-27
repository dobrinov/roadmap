import { describe, expect, it } from 'vitest';
import { SAMPLE_PLAN, computeIssues, parse } from '@gantt/core';
import { computeLayout, defaultView, fillLayout } from '../src/layout';

const doc = parse(SAMPLE_PLAN);
const sample = doc;
const issues = computeIssues(doc);

describe('layout', () => {
  for (const zoom of ['week', 'month', 'quarter'] as const) {
    it(`lays out ${zoom}`, () => {
      const l = computeLayout(doc, { ...defaultView(doc), zoom }, issues);
      expect(l.rows.length).toBeGreaterThan(3);
      expect(new Set(l.rows.map((r) => r.key)).size).toBe(l.rows.length);
      expect(l.width).toBeGreaterThan(100);
    });
  }
});

describe('company layout', () => {
  it('one summary bar per initiative, links between initiatives only', async () => {
    const { SAMPLE_COMPANY, buildCompany, computeIssues: issuesOf, parse: p, parseSpace } = await import('@gantt/core');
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
  const view = { ...defaultView(doc), zoom: 'week' as const };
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
