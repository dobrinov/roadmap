import { describe, expect, it } from 'vitest';
import { type Issue, computeIssues, parse } from '@gantt/core';
import { SAMPLE_PLAN } from '../../core/test/fixtures';
import { healthIssues, healthLabel, healthOf } from '../src/health';

const CLEAN = `plan "Clean"
range Nov 2026 .. Mar 2027
today 2026-11-28
phase build "Build" blue solid
phase ga    "GA"    green milestone

# Goal
## Thing
build  Dec 7 2026 .. Jan 4 2027  push-build
ga     Jan 29 2027              launch  after push-build

moved push-build  Nov 30 2026 .. Dec 18 2026  to  Dec 7 2026 .. Jan 4 2027  on Nov 28 2026
moved launch  Jan 15 2027  to  Jan 29 2027  on Dec 3 2026
`;

const issue = (severity: Issue['severity'], id: string = severity): Issue => ({ id, severity, kind: 'stale', title: id, detail: '' });

describe('health count', () => {
  it('never counts logged date changes', () => {
    const doc = parse(CLEAN);
    expect(doc.dateChanges.length).toBe(2);
    const h = healthOf(healthIssues(computeIssues(doc)));
    expect(h.total).toBe(0);
    expect(healthLabel(h)).toBe('On track');
  });

  it('counts errors and warnings, not "still open" info or notes', () => {
    const list = [issue('error'), issue('warning'), issue('info'), issue('note')];
    expect(healthIssues(list).map((i) => i.id)).toEqual(['error', 'warning']);
    expect(healthOf(list)).toEqual({ total: 2, errors: 1, warnings: 1 });
    expect(healthLabel(healthOf(list))).toBe('2 to look at');
  });

  it('adds company-level problems as errors', () => {
    expect(healthOf([issue('warning')], 2)).toEqual({ total: 3, errors: 2, warnings: 1 });
  });

  it('gives the same number however the issues are filtered first', () => {
    const issues = computeIssues(parse(SAMPLE_PLAN));
    expect(healthOf(issues)).toEqual(healthOf(healthIssues(issues)));
    expect(healthOf(issues).total).toBe(healthIssues(issues).length);
  });
});
