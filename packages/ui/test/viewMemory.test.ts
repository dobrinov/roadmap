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
