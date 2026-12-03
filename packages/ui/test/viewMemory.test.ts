import { describe, expect, it } from 'vitest';
import { withSaved } from '../src/viewMemory';

describe('saved views', () => {
  const base = { zoom: 'month' as const, collapsed: {}, collapseByDefault: true, hiddenPhases: {}, editable: true };
  it('brings back the zoom, open groups and filters', () => {
    const v = withSaved(base, { zoom: 'quarter', collapsed: { a: false }, collapseByDefault: false, hiddenPhases: { beta: true }, showDone: true });
    expect(v).toMatchObject({ zoom: 'quarter', collapsed: { a: false }, collapseByDefault: false, hiddenPhases: { beta: true }, showDone: true, editable: true });
  });
  it('brings back the high-level or external board, and Weeks or Months leave it', async () => {
    const { setZoom } = await import('../src/layout');
    const v = withSaved(base, { zoom: 'week', board: 'external' });
    expect(v).toMatchObject({ zoom: 'week', board: 'external' });
    expect(setZoom(v, 'week').board).toBeUndefined();
  });
  it('keeps the defaults when nothing was saved', () => {
    expect(withSaved(base, {})).toEqual(base);
  });
});

describe('remembering the page', () => {
  it('keeps the page a plan was left on (chart, log, update or team) through a refresh', async () => {
    const store = new Map<string, string>();
    const g = globalThis as { localStorage?: unknown };
    const before = g.localStorage;
    g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    try {
      const { loadView, saveView } = await import('../src/viewMemory');
      saveView('/plans/a.roadmap', { zoom: 'month', collapsed: {}, hiddenPhases: {} }, { allDeps: false, compare: false, page: 'log' });
      expect(loadView('/plans/a.roadmap').page).toBe('log');
      expect(loadView('/plans/b.roadmap').page).toBeUndefined();
    } finally { g.localStorage = before; }
  });
});

describe('shared links', () => {
  it('carry the page and the whole view, and come back the same', async () => {
    const { decodeLinkView, encodeLinkView, snapshotView } = await import('../src/viewMemory');
    const v = snapshotView({ zoom: 'quarter', board: 'high', reach: 60, collapsed: { a: false, 'ünï': true }, collapseByDefault: false, hiddenPhases: { beta: true }, attention: true },
      { allDeps: true, compare: false, page: 'log' });
    const s = encodeLinkView(v);
    expect(s).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeLinkView(s)).toEqual({ zoom: 'quarter', board: 'high', reach: 60, collapsed: { a: false, 'ünï': true }, collapseByDefault: false, hiddenPhases: { beta: true }, attention: true, allDeps: true, compare: false, showDone: false, page: 'log' });
  });
  it('ignore what a link may not set, and links that cannot be read', async () => {
    const { decodeLinkView } = await import('../src/viewMemory');
    const s = btoa(JSON.stringify({ zoom: 'decade', board: 'secret', collapsed: { a: 'yes', b: true }, editable: true })).replace(/=+$/, '');
    expect(decodeLinkView(s)).toEqual({ collapsed: { b: true }, showDone: false, attention: false, allDeps: false, compare: false });
    expect(decodeLinkView('%%%')).toBeNull();
  });
});

describe('remembered open and closed goals', () => {
  it('fit while every goal and plan they name is still there', async () => {
    const { groupsConflict } = await import('../src/viewMemory');
    expect(groupsConflict({ growth: false, 'plan:shop': true }, ['growth', 'risk', 'plan:shop'])).toBe(false);
    expect(groupsConflict({}, [])).toBe(false);
    expect(groupsConflict({ growth: false, renamed: true }, ['growth', 'risk'])).toBe(true);
  });
  it('on a conflict, start again from every goal collapsed', async () => {
    const { freshGroups } = await import('../src/viewMemory');
    const v = freshGroups({ zoom: 'week', collapsed: { gone: false }, collapseByDefault: false, foldSections: true, hiddenPhases: { beta: true } });
    expect(v).toMatchObject({ zoom: 'week', collapsed: {}, collapseByDefault: true, hiddenPhases: { beta: true } });
    expect(v.foldSections).toBeUndefined();
  });
  it('brings back Collapse all in the company view', () => {
    const base = { zoom: 'month' as const, collapsed: {}, collapseByDefault: true, hiddenPhases: {} };
    expect(withSaved(base, { foldSections: true }).foldSections).toBe(true);
  });
});

describe('a shared link', () => {
  it('carries which goals are open, Collapse all, and folded plans, even when all are at their defaults', async () => {
    const { encodeLinkView, decodeLinkView, snapshotView } = await import('../src/viewMemory');
    const open = snapshotView({ zoom: 'month', collapsed: { growth: false, 'plan:shop': true }, collapseByDefault: true, foldSections: true, hiddenPhases: {} }, { allDeps: false, compare: false });
    expect(decodeLinkView(encodeLinkView(open))).toMatchObject({ collapsed: { growth: false, 'plan:shop': true }, collapseByDefault: true, foldSections: true });
    const closed = snapshotView({ zoom: 'month', collapsed: {}, collapseByDefault: true, hiddenPhases: {} }, { allDeps: false, compare: false });
    expect(decodeLinkView(encodeLinkView(closed))!.collapseByDefault).toBe(true);
  });
});
