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

export type Rule = { kind: 'buffer'; days: number; phase: string; line: number };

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
  tentative: boolean;
  form: WhenForm;
  label?: string;
  by?: string;
  /** The line it is drawn on inside its initiative (1 = top), when someone placed it there. */
  lane?: number;
  after: string[];
  done: boolean;
  /** A date agreed by all stakeholders (`fixed` in the file). Goal dates, which may move, are the default. */
  fixed: boolean;
  /** 0-based line index in the file. */
  line: number;
  /** [start, end) character offsets of the date expression within the line. */
  whenSpan: [number, number];
  initiativeId: string;
  visionId: string;
}

export interface MaybeWindow {
  start?: Day;
  end?: Day;
  text: string;
}

export interface Initiative {
  id: string;
  title: string;
  line: number;
  visionId: string;
  items: Item[];
  maybe?: MaybeWindow;
  /** Flagged as blocked on its heading: `## Title  blocked "reason"`. The reason may be empty. */
  blocked?: { reason: string };
  /** A planned timeframe written on the heading (`## Title  Jan .. Mar 2027`), with or without phases. */
  window?: { start: Day; end: Day; text: string };
  /** How its phases are laid out on the chart: `## Title  lanes one`. Unset follows the plan's `lanes` line. */
  lanes?: LaneMode;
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
  line: number;
  initiatives: Initiative[];
}

/**
 * A logged change to a phase's dates (`moved <id> <from> to <to> on <day>` in the file): the log of what moved and when.
 * Deleting the line takes it out of the log.
 */
export interface DateChange {
  id: string;
  from: { start: Day; end: Day };
  to: { start: Day; end: Day };
  /** The day it was logged. */
  on: Day;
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
  /**
   * `section "Name"` lines: the goals after one belong to it, until the next. The company view writes one per plan,
   * so the plan's name shows above its goals wherever the chart is drawn.
   */
  sections: Array<{ title: string; visionIds: string[]; line: number }>;
  diagnostics: Diagnostic[];
  /** Reference day used to infer years for "Mon D" dates. */
  refDay: Day;
}
