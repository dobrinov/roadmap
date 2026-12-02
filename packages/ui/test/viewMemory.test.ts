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
