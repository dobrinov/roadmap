import type { Day } from './dates';

export type PhaseStyle = 'solid' | 'dashed' | 'hatched' | 'milestone';

export interface Phase {
  id: string;
  name: string;
  /** Named colour (blue, violet…) or #hex. */
  color: string;
  style: PhaseStyle;
  required: boolean;
  /** May appear anywhere in an initiative (e.g. external waits). */
  anywhere: boolean;
  line: number;
}

export interface Brand {
  name?: string;
  logo?: string;
  accent?: string;
  font?: string;
  theme?: 'light' | 'dark';
}

export type Rule = {
  kind: 'buffer'; days: number; phase: string; line: number;
  /** Company view: applies only to this team's items (ids "<team>--<id>"). Unset: every item. */
  team?: string;
};

export type WhenForm = 'single' | 'range' | 'duration';

export interface Item {
  id: string;
  /** True when the id was written in the file (and can be referenced). */
  explicitId: boolean;
  phase: string;
  start: Day;
  /** Inclusive end day. Equals start for milestones / single days. */
  end: Day;
  softEnd: boolean;
  /**
   * How long it can take at most, when that's a range ("6 to 8 weeks": `Dec 19 +6w ~+8w` or `Dec 19 .. Jan 30 ~Feb 13`).
   * `end` is the likely end, what the plan schedules by; the work after it is at risk until this day.
   */
  latest?: Day;
  tentative: boolean;
  form: WhenForm;
  label?: string;
  by?: string;
  /** The line it is drawn on inside its initiative (1 = top), when someone placed it there. */
  lane?: number;
  /** `also <goal id>…`: goals it counts toward besides its own (a launch under Cards that is APAC's too). */
  also?: string[];
  after: string[];
  done: boolean;
  /** A date agreed by all stakeholders (`fixed` in the file). Goal dates, which may move, are the default. */
  fixed: boolean;
  /**
   * A milestone that happens when what it waits on is ready (`when ready` in place of its date). Its date is worked
   * out when the plan is read: the day its `after` work ends, plus any buffer rule for its phase, moved past a freeze
   * that stops it, and never before today while it is open. So it moves by itself when that work moves.
   */
  ready?: boolean;
  /**
   * A buffer or dependency warning someone has looked at and accepted (`accepted "reason"` in the file). The warning
   * stays in the list, greyed out with the reason, but no longer counts as a problem.
   */
  accepted?: string;
  /**
   * Its problems put aside for now (`snoozed until Jan 12 "Waiting on legal"`): listed greyed out with the reason,
   * and not counted, until that day. Then they count again.
   */
  snoozed?: Snooze;
  /** Things not yet clear about it (`question <id> "…"` lines), and the answers once they come (`answer "…"`). */
  questions: Question[];
  /** 0-based line index in the file. */
  line: number;
  /** [start, end) character offsets of the date expression within the line. */
  whenSpan: [number, number];
  initiativeId: string;
  visionId: string;
}

/** Problems put aside until a day, with why: nothing can be done about them yet. */
export interface Snooze {
  /** The day they come back (they're quiet before it). */
  until: Day;
  reason: string;
}

/** Something not clear about a phase or a launch. Once it has an answer, it is resolved. */
export interface Question {
  text: string;
  answer?: string;
  /** 0-based line index of its `question` line. */
  line: number;
}

export interface MaybeWindow {
  start?: Day;
  end?: Day;
  text: string;
}

export interface Initiative {
  id: string;
  title: string;
  /** A short description: `> …` lines right under its heading. */
  description?: string;
  /**
   * What it means for customers, in their words (`public "…"` under its heading). The External view and customer
   * presentations show this instead of the description; without it the item is held back from customers.
   */
  public?: string;
  /** Never shown to customers (`internal` under its heading): the External view and customer decks leave it out. */
  internal?: boolean;
  line: number;
  visionId: string;
  items: Item[];
  maybe?: MaybeWindow;
  /** Flagged as blocked on its heading: `## Title  blocked "reason"`. The reason may be empty (`blocked ""`). */
  blocked?: { reason: string };
  /** A planned timeframe written on the heading (`## Title  Jan .. Mar 2027`), with or without phases. */
  window?: { start: Day; end: Day; text: string };
  /** How its phases are laid out on the chart: `## Title  lanes one`. Unset follows the plan's `lanes` line. */
  lanes?: LaneMode;
  /** At least this many lines (swimlanes), so lines added by hand stay even while empty: `## Title  lanes 3`. */
  laneCount?: number;
  /** Its own problems (blocked, outside its timeframe) put aside until a day: `## Title  snoozed until Jan 12 "why"`. */
  snoozed?: Snooze;
  /** Required phases this initiative doesn't need (`## Title  no ga`), so it gets no "has no GA" note. */
  skips?: string[];
  /** Who leads it: a person's id from the plan's team (`lead "maya"` under its heading). */
  lead?: string;
}

/**
 * auto: one line, with extra lanes only where phases overlap.
 * one: everything on one line, overlaps and all.
 * split: a lane for each phase (launches sit on the lane of what they follow).
 */
export type LaneMode = 'auto' | 'one' | 'split';
export const LANE_MODES: LaneMode[] = ['auto', 'one', 'split'];

export interface Vision {
  id: string;
  title: string;
  /** A short description: `> …` lines right under its heading. */
  description?: string;
  /** Who leads the whole goal: a `lead "id"` line under its heading (a person's id from the team). */
  lead?: string;
  /** `# Title  archived`: everything in it is done and put away. It stays in the file and the log, and leaves the chart (until finished work is shown) and the weekly reports. */
  archived?: boolean;
  line: number;
  initiatives: Initiative[];
}

/**
 * A logged change to a phase's dates (`moved <id> <from> to <to> on <day>` in the file): the log of what moved and when.
 * Deleting the line takes it out of the log.
 */
export interface DateChange {
  id: string;
  from: DateSpan;
  to: DateSpan;
  /** The day it was logged. */
  on: Day;
  line: number;
  /** Why it moved: `because "…"`, or a trailing `// comment` (how teams wrote reasons before there was a field). */
  reason?: string;
  /** `rescope`: the work itself changed, so a shorter or earlier phase isn't shown as progress. */
  rescope?: boolean;
  /** `as "…"`: the phase's name when it was logged, so a later rename doesn't rewrite the log. */
  name?: string;
  /** Who logged it (a person's id). */
  by?: string;
  /** The initiative it was in when logged (its id). */
  about?: string;
  /** An old `moved` line, from before date changes were notes in the work log. */
  legacy?: boolean;
}

/** Logged dates, with the soft end (`~`) and tentative (`?`) marks they had. */
export interface DateSpan {
  start: Day;
  end: Day;
  softEnd?: boolean;
  tentative?: boolean;
}

/**
 * A release freeze: days when nothing is released (`freeze "Holiday freeze" Dec 18 .. Jan 4`). Work carries on
 * through it; a launch inside it is flagged. Written before any goal it is for the whole plan; under a goal (#) it is
 * for that goal only; right under a `section` line (the company view) it is for that plan's goals.
 */
export interface Freeze {
  name: string;
  start: Day;
  /** Inclusive. */
  end: Day;
  /** The goals it is for. Unset: everyone. */
  visionIds?: string[];
  /**
   * The phases it stops (`stops beta launch`): work of these kinds is flagged when it overlaps the freeze. Unset: the
   * plan's milestone phases (launches).
   */
  stops?: string[];
  line: number;
}

export interface Diagnostic {
  line: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface Doc {
  text: string;
  lines: string[];
  title?: string;
  range?: { start: Day; end: Day };
  today?: Day;
  /** The month (0 = January) the financial year starts in; quarters count from it. */
  yearStart: number;
  /** The plan's default lane layout for initiatives (`lanes one`); 'auto' when unset. */
  lanes: LaneMode;
  brand: Brand;
  rules: Rule[];
  processName?: string;
  usesProcess?: string;
  phases: Phase[];
  phaseById: Map<string, Phase>;
  visions: Vision[];
  initiatives: Initiative[];
  items: Item[];
  itemById: Map<string, Item>;
  /** Recorded date changes, in file order. */
  dateChanges: DateChange[];
  /** Release freezes, in file order. */
  freezes: Freeze[];
  /**
   * `section "Name"` lines: the goals after one belong to it, until the next. The company view writes one per plan,
   * so the plan's name shows above its goals wherever the chart is drawn.
   */
  sections: Array<{ title: string; visionIds: string[]; line: number }>;
  diagnostics: Diagnostic[];
  /** The first day of `yearWindow`. */
  refDay: Day;
  /** Where dates written without a year are placed: the `range`, or the twelve months around today (see `resolveYear`). */
  yearWindow: { start: Day; end: Day };
}
