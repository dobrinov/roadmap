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
  after: string[];
  done: boolean;
  /** An agreed, committed date. Flexible (goal) dates are the default. */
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
}

export interface Vision {
  id: string;
  title: string;
  line: number;
  initiatives: Initiative[];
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
  diagnostics: Diagnostic[];
  /** Reference day used to infer years for "Mon D" dates. */
  refDay: Day;
}
