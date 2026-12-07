import type { Day } from './dates';
import type { Issue } from './checks';
import { type Assessment, type WeekEntry, assessInitiative, bare, weekEntries, weekOf } from './weekly';
import { MONTHS, ymd } from './dates';
import { type Note, type NoteSource, isConcern, readNotes } from './worklog';
import type { Doc } from './types';

/**
 * The weekly report for leaders: every goal of the roadmap with a traffic light and why it has that colour, and under
 * it, initiative by initiative, what was delivered, the problems and risks (with what we're doing about them) and the
 * decisions. What was logged about a whole goal goes in its "Other" group. Topics that aren't on the roadmap come
 * last, without a light. Problems and risks logged in an earlier week stay in until they're marked resolved.
 */

export type Light = 'green' | 'amber' | 'red' | 'none';
export type ReportKind = WeekEntry['kind'];

/** The order a group's lines are read in. */
export const REPORT_KINDS: ReportKind[] = ['delivered', 'problem', 'risk', 'decided', 'moved', 'reached', 'happened'];

export interface ReportItem {
  key: string;
  kind: ReportKind;
  text: string;
  /** The day it was logged. */
  on: Day;
  /** A problem or risk logged before the week that is still open. */
  carried: boolean;
  by?: string;
  doing?: string;
  need?: string;
  context?: string;
  sources: NoteSource[];
  move?: WeekEntry['move'];
  noteLine?: number;
}

export interface ReportGroup {
  /** The initiative's id; `other` for what was logged about the whole goal; a topic's groups have none. */
  id: string;
  /** The initiative's title, "Other", or empty for a topic's only group. */
  name: string;
  initiativeId?: string;
  /** An initiative's status and why. */
  assessment?: Assessment;
  items: ReportItem[];
}

export interface ReportGoal {
  id: string;
  name: string;
  /** A goal of the roadmap (with a light), or a topic that isn't on it. */
  onRoadmap: boolean;
  /** Null for a topic that isn't on the roadmap. */
  light: Light | null;
  /** Why it has its light, in a sentence or two. */
  why: string;
  groups: ReportGroup[];
  counts: Partial<Record<ReportKind, number>>;
}

export interface GoalReport {
  /** The Monday of the week. */
  week: Day;
  /** Its last day: the Sunday, or later for a report that runs on into the next week (a Monday's report). */
  end: Day;
  goals: ReportGoal[];
  offRoadmap: ReportGoal[];
}

const LIGHT_OF = { 'at-risk': 'red', watch: 'amber', 'on-track': 'green', done: 'green' } as const;
const RANK: Record<Light, number> = { none: 0, green: 1, amber: 2, red: 3 };

function itemOfEntry(e: WeekEntry): ReportItem {
  return {
    key: e.key, kind: e.kind, text: e.text, on: e.on, carried: false, by: e.by, doing: e.doing, need: e.need,
    context: e.context, sources: e.sources ?? [], move: e.move, noteLine: e.noteLine,
  };
}

function itemOfNote(n: Note): ReportItem {
  return {
    key: `note:${n.on}:${n.kind}:${n.text.slice(0, 48)}`, kind: n.kind, text: n.text, on: n.on, carried: true, by: n.by,
    doing: n.doing, need: n.need, context: n.context, sources: n.sources ?? [], noteLine: n.line,
  };
}

/** Where a line goes: an initiative, a whole goal, or a topic off the roadmap. */
type Home = { kind: 'initiative'; id: string } | { kind: 'goal'; id: string } | { kind: 'topic'; name: string };

export function goalReport(doc: Doc, week: Day, issues: Issue[] = [], end: Day = week + 6): GoalReport {
  const entries = weekEntries(doc, week, end);
  const homes: Array<{ home: Home; item: ReportItem }> = [];
  const hasIni = (id?: string) => !!id && doc.initiatives.some((i) => i.id === id);
  const hasGoal = (id?: string) => !!id && doc.visions.some((v) => v.id === id);

  for (const e of entries) {
    if (e.kind === 'happened' && !e.text.trim()) continue;
    const home: Home = e.initiativeId ? { kind: 'initiative', id: e.initiativeId }
      : e.goalId && hasGoal(e.goalId) ? { kind: 'goal', id: e.goalId }
      : { kind: 'topic', name: e.topic ?? e.initiativeName ?? 'Other' };
    homes.push({ home, item: itemOfEntry(e) });
  }
  // Problems and risks from earlier weeks that are still open.
  for (const n of readNotes(doc)) {
    if (!isConcern(n.kind) || n.resolved || n.on >= week) continue;
    const home: Home = hasIni(n.about) ? { kind: 'initiative', id: n.about! }
      : hasGoal(n.goal) && !n.about ? { kind: 'goal', id: n.goal! }
      : { kind: 'topic', name: n.topic ?? n.aboutName ?? 'Other' };
    homes.push({ home, item: itemOfNote(n) });
  }

  const order = (items: ReportItem[]) => [...items].sort((a, b) => REPORT_KINDS.indexOf(a.kind) - REPORT_KINDS.indexOf(b.kind) || a.on - b.on);
  const countOf = (groups: ReportGroup[]) => {
    const c: Partial<Record<ReportKind, number>> = {};
    for (const g of groups) for (const it of g.items) c[it.kind] = (c[it.kind] ?? 0) + 1;
    return c;
  };

  const goals: ReportGoal[] = doc.visions.map((v) => {
    const groups: ReportGroup[] = [];
    for (const ini of v.initiatives) {
      const items = homes.filter((h) => h.home.kind === 'initiative' && h.home.id === ini.id).map((h) => h.item);
      if (!items.length) continue;
      groups.push({ id: ini.id, name: ini.title, initiativeId: ini.id, assessment: assessInitiative(doc, ini.id, entries, week, issues, end), items: order(items) });
    }
    const own = homes.filter((h) => h.home.kind === 'goal' && h.home.id === v.id).map((h) => h.item);
    if (own.length) groups.push({ id: 'other', name: 'Other', items: order(own) });
    const { light, why } = goalLight(groups);
    return { id: v.id, name: v.title, onRoadmap: true, light, why, groups, counts: countOf(groups) };
  });

  // Topics with open problems first, then risks, then the rest, each in the order they were first logged.
  const weight = (name: string) => {
    const kinds = homes.filter((h) => h.home.kind === 'topic' && h.home.name === name).map((h) => h.item.kind);
    return kinds.includes('problem') ? 0 : kinds.includes('risk') ? 1 : 2;
  };
  const topics = [...new Set(homes.filter((h) => h.home.kind === 'topic').map((h) => (h.home as { name: string }).name))]
    .map((name, i) => ({ name, i, w: weight(name) })).sort((a, b) => a.w - b.w || a.i - b.i).map((t) => t.name);
  const offRoadmap: ReportGoal[] = topics.map((name) => {
    const items = homes.filter((h) => h.home.kind === 'topic' && h.home.name === name).map((h) => h.item);
    const groups = [{ id: `topic:${name}`, name: '', items: order(items) }];
    return { id: `topic:${name}`, name, onRoadmap: false, light: null, why: 'Not on the roadmap, so it has no traffic light.', groups, counts: countOf(groups) };
  });

  return { week, end, goals, offRoadmap };
}

/**
 * A goal's light is its worst initiative's status (at risk is red, watch amber, on track or done green); open
 * problems and risks logged about the whole goal count too. Nothing logged and nothing open: no light.
 */
function goalLight(groups: ReportGroup[]): { light: Light; why: string } {
  if (!groups.length) return { light: 'none', why: 'Nothing was logged this week, so there is no status.' };
  const parts: Array<{ light: Light; text: string }> = [];
  // Initiatives with the same reason share one sentence ("A and B: waiting on Legal").
  const byReason = new Map<string, { light: Light; names: string[] }>();
  for (const g of groups) {
    if (!g.assessment) continue;
    const r = byReason.get(g.assessment.reason) ?? { light: LIGHT_OF[g.assessment.status], names: [] };
    r.names.push(g.name);
    byReason.set(g.assessment.reason, r);
  }
  for (const [reason, r] of byReason) {
    const names = r.names.length > 1 ? `${r.names.slice(0, -1).join(', ')} and ${r.names.at(-1)}` : r.names[0];
    parts.push({ light: r.light, text: `${names}: ${reason}.` });
  }
  for (const g of groups) {
    if (g.assessment) continue;
    else {
      const open = g.items.find((i) => isConcern(i.kind));
      if (open) parts.push({ light: open.kind === 'problem' && open.need ? 'red' : 'amber', text: `${open.kind === 'risk' ? 'A risk' : 'A problem'} for the whole goal: ${bare(open.text)}.` });
    }
  }
  const worst = parts.reduce<Light>((w, p) => (RANK[p.light] > RANK[w] ? p.light : w), 'green');
  if (worst === 'green') return { light: 'green', why: 'No open problems or risks.' };
  const drivers = parts.filter((p) => p.light === worst).map((p) => p.text);
  return { light: worst, why: drivers.slice(0, 3).join(' ') + (drivers.length > 3 ? ` And ${drivers.length - 3} more.` : '') };
}

/**
 * The report a day shows first: last week's on a Monday (reports go out on Mondays, so it runs on to that day),
 * otherwise this week's so far.
 */
export function reportPeriod(today: Day): { week: Day; end: Day } {
  return { week: weekOf(today - 1), end: today };
}

/** The period that starts on a Monday: to its Sunday, unless it's the latest, which runs to today. */
export function periodOf(week: Day, today: Day): { week: Day; end: Day } {
  const latest = reportPeriod(today);
  return week >= latest.week ? latest : { week, end: week + 6 };
}

/** "30 Nov – 7 Dec 2026". */
export function rangeLabel(from: Day, to: Day): string {
  const a = ymd(from);
  const b = ymd(to);
  const left = a.year !== b.year ? `${a.date} ${MONTHS[a.month0]} ${a.year}` : a.month0 !== b.month0 ? `${a.date} ${MONTHS[a.month0]}` : `${a.date}`;
  return `${left} – ${b.date} ${MONTHS[b.month0]} ${b.year}`;
}

/** What each kind of line is called in the report. */
export const REPORT_KIND_NAMES: Record<ReportKind, string> = {
  delivered: 'Delivered', problem: 'Problem', risk: 'Risk', decided: 'Decision', moved: 'Date moved', reached: 'Milestone', happened: 'Also',
};
export const LIGHT_NAMES: Record<Light | 'off', string> = { green: 'Green', amber: 'Amber', red: 'Red', none: 'No update', off: 'Not on the roadmap' };

/** One line under a goal's name: the worst open thing, or else the first thing delivered. */
export function goalSummary(g: ReportGoal): string {
  const items = g.groups.flatMap((x) => x.items);
  const pick = items.find((i) => i.kind === 'problem' && i.need) ?? items.find((i) => i.kind === 'problem') ?? items.find((i) => i.kind === 'risk')
    ?? items.find((i) => i.kind === 'delivered') ?? items[0];
  return pick ? `${bare(pick.text)}.` : 'Nothing logged this week.';
}

const DOT: Record<Light | 'off', string> = { green: '🟢', amber: '🟡', red: '🔴', none: '⚪', off: '▫️' };

/** A line of the report as text: "Problem: … → what we're doing". */
function itemText(it: ReportItem): string {
  const text = it.move ? `${it.move.what} ${it.move.from ? `${it.move.from} → ` : ''}${it.move.to}${it.text ? `: ${it.text}` : ''}` : it.text.trim();
  return `${REPORT_KIND_NAMES[it.kind]}: ${text}${it.carried ? ' (still open)' : ''}${it.doing ? ` → _${it.doing.trim()}_` : ''}${it.need ? ` *Needs:* ${it.need.trim()}` : ''}`;
}

/**
 * The report for Slack (its own bold and italics): each goal with its light and why, then its initiatives' lines;
 * topics off the roadmap last. The context stays behind the link.
 */
export function reportText(doc: Doc, report: GoalReport, opts: { link?: string } = {}): string {
  const out: string[] = [`*${doc.title ?? 'Plan'} · Weekly report · ${rangeLabel(report.week, report.end)}*`];
  const goal = (g: ReportGoal) => {
    const light = g.light ?? 'off';
    out.push('', `${DOT[light]} *${g.name}*${g.light && g.light !== 'none' ? ` — ${LIGHT_NAMES[light]}` : ''}`);
    if (!g.groups.length) { out.push('_Nothing logged this week._'); return; }
    if (g.light && g.light !== 'green') out.push(`_${g.why}_`);
    for (const grp of g.groups) {
      if (grp.name) out.push(`*${grp.name}*`);
      for (const it of grp.items) out.push(`• ${itemText(it)}`);
    }
  };
  if (report.goals.length) { out.push('', '*ROADMAP GOALS*'); report.goals.forEach(goal); }
  if (report.offRoadmap.length) { out.push('', '*NOT ON THE ROADMAP*'); report.offRoadmap.forEach(goal); }
  if (opts.link) out.push('', `Details and context: ${opts.link}`);
  return out.join('\n');
}
