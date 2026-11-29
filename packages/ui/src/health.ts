import type { Issue } from '@gantt/core';

/**
 * The one definition of "something to look at", shared by the health pill, row tooltips, the Plan health panel,
 * slides, the company drawer and exported HTML, so they never disagree.
 *
 * Errors and warnings count. "Still open" info and notes don't: they are reminders, not problems. A logged date
 * change (a `moved` line) is history and never produces an issue in the first place.
 */
export function isProblem(issue: Issue): boolean {
  return issue.severity === 'error' || issue.severity === 'warning';
}

/** The issues that count, in the order they came. */
export function healthIssues(issues: Issue[]): Issue[] {
  return issues.filter(isProblem);
}

export interface Health {
  /** Everything to look at: errors, warnings and any extra problems (cross-team clashes in the company view). */
  total: number;
  errors: number;
  warnings: number;
}

/**
 * Counts what needs looking at. `extraErrors` and `extraWarnings` are problems that aren't issues of a plan (the
 * company's own checks). A cross-team clash is listed for both teams but counted once: the copy told to the team
 * that causes it (`causeOf`) doesn't count.
 */
export function healthOf(issues: Issue[], extraErrors = 0, extraWarnings = 0): Health {
  const own = issues.filter((i) => !i.causeOf);
  const errors = own.filter((i) => i.severity === 'error').length + extraErrors;
  const warnings = own.filter((i) => i.severity === 'warning').length + extraWarnings;
  return { total: errors + warnings, errors, warnings };
}

/** "3 to look at", or "On track" when there is nothing. */
export function healthLabel(h: Health): string {
  return h.total ? `${h.total} to look at` : 'On track';
}
