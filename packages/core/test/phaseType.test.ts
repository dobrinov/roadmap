import { describe, expect, it } from 'vitest';
import { parse, setItemPhase } from '../src';

const PLAN = `plan "Cards"
range Nov 2026 .. Mar 2027
today Nov 28 2026

phase build  "Build"  blue    solid      required
phase beta   "Beta"   green   solid      optional
phase ga     "GA"     green   milestone  optional

# Cards
## Push provisioning
build  Nov 30 .. Dec 18  push-build
beta   Dec 21 .. Jan 8   push-beta  after push-build
ga     when ready        launch     after push-beta
`;

describe('changing the type of a timeline', () => {
  const d = parse(PLAN);

  it('swaps the phase and keeps dates, id, links and columns', () => {
    const t = setItemPhase(d, 'push-beta', 'build');
    const it = parse(t).itemById.get('push-beta')!;
    expect(it).toMatchObject({ phase: 'build', start: d.itemById.get('push-beta')!.start, end: d.itemById.get('push-beta')!.end, after: ['push-build'] });
    expect(t).toContain('build  Dec 21 .. Jan 8   push-beta  after push-build');
    expect(parse(t).diagnostics).toEqual([]);
  });

  it('a bar that becomes a launch keeps its start', () => {
    const it = parse(setItemPhase(d, 'push-beta', 'ga')).itemById.get('push-beta')!;
    expect(it.phase).toBe('ga');
    expect(it.end).toBe(it.start);
    expect(it.start).toBe(d.itemById.get('push-beta')!.start);
  });

  it('a launch that becomes a bar runs three weeks, and is no longer "when ready"', () => {
    const t = setItemPhase(d, 'launch', 'beta');
    const p = parse(t);
    const it = p.itemById.get('launch')!;
    expect(it.phase).toBe('beta');
    expect(it.ready).toBeFalsy();
    expect(t).not.toContain('when ready');
    expect(it.end - it.start).toBe(20);
    expect(it.start).toBe(d.itemById.get('launch')!.start);
    expect(p.diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
  });

  it('leaves the plan alone when nothing changes', () => {
    expect(setItemPhase(d, 'push-beta', 'beta')).toBe(d.text);
  });
});
