import type { Day } from './dates';
import type { Issue } from './checks';
import { type Assessment, type WeekEntry, assessInitiative, bare, weekEntries, weekOf } from './weekly';
import { MONTHS, ymd } from './dates';
import { describeDateChange } from './changes';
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
  /** Every phase and launch whose dates were changed in the week, biggest slips first. */
  dateChanges: ReportDateChange[];
}

/** A phase's or launch's dates as they changed over the week: several changes to one are one, from first to last. */
export interface ReportDateChange {
  key: string;
  /** The phase's name (as logged), and where it is. */
  title: string;
  initiative?: string;
  goal?: string;
  from: string;
  to: string;
  /** "2 weeks later", "Same start, ends 3 days earlier"… */
  shift: string;
  /** Days the end moved (positive = later). */
  days: number;
  tone: 'later' | 'earlier' | 'same';
  /** Why, from the changes that said. */
  reason?: string;
  /** The last day it was changed. */
  on: Day;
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

  return { week, end, goals, offRoadmap, dateChanges: reportDateChanges(doc, week, end) };
}

const TONE_RANK = { later: 0, earlier: 1, same: 2 } as const;

/** The week's date changes, one a phase (net, from the first change's dates to the last's); ones that came back to where they were are left out. */
export function reportDateChanges(doc: Doc, week: Day, end: Day = week + 6): ReportDateChange[] {
  const byItem = new Map<string, Doc['dateChanges']>();
  for (const c of doc.dateChanges) {
    if (c.on < week || c.on > end) continue;
    byItem.set(c.id, [...(byItem.get(c.id) ?? []), c]);
  }
  const out: ReportDateChange[] = [];
  for (const [id, cs] of byItem) {
    const first = cs[0]!, last = cs.at(-1)!;
    const net = { ...last, from: first.from, rescope: cs.some((c) => c.rescope), name: first.name ?? last.name };
    const v = describeDateChange(doc, net);
    if (net.from.start === net.to.start && net.from.end === net.to.end && !net.rescope) continue;
    const it = doc.itemById.get(id);
    const iniId = it?.initiativeId ?? net.about;
    const ini = doc.initiatives.find((i) => i.id === iniId);
    const goal = ini && doc.visions.find((g) => g.id === ini.visionId)?.title;
    const reasons = [...new Set(cs.map((c) => c.reason?.trim()).filter((r): r is string => !!r))];
    out.push({
      key: `${id}:${last.line}`, title: v.title, ...(ini ? { initiative: ini.title } : {}), ...(goal ? { goal } : {}),
      from: v.from, to: v.to, shift: v.shift, days: v.days, tone: v.tone, ...(reasons.length ? { reason: reasons.join('; ') } : {}), on: last.on,
    });
  }
  return out.sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone] || Math.abs(b.days) - Math.abs(a.days) || a.title.localeCompare(b.title));
}

/** "3 dates changed: 2 later (up to 3 weeks), 1 earlier." Empty when none did. */
export function dateChangesSummary(changes: ReportDateChange[]): string {
  if (!changes.length) return '';
  const later = changes.filter((c) => c.tone === 'later');
  const earlier = changes.filter((c) => c.tone === 'earlier');
  const same = changes.length - later.length - earlier.length;
  const most = Math.max(0, ...later.map((c) => c.days));
  const span = (n: number) => (n % 7 === 0 ? `${n / 7} week${n === 7 ? '' : 's'}` : `${n} day${n === 1 ? '' : 's'}`);
  const parts = [
    later.length ? `${later.length} later${later.length > 1 ? ` (up to ${span(most)})` : ` (${span(most)})`}` : '',
    earlier.length ? `${earlier.length} earlier` : '',
    same ? `${same} reshaped` : '',
  ].filter(Boolean);
  return `${changes.length} date${changes.length === 1 ? '' : 's'} changed: ${list(parts)}.`;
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
 * The report a day shows first: the last full week, Monday to Sunday. A week gets its report once it's over, so
 * there's never one for part of a week; reports go out the following week (usually the Monday).
 */
export function reportPeriod(today: Day): { week: Day; end: Day } {
  const week = weekOf(today) - 7;
  return { week, end: week + 6 };
}

/** A report's week: Monday to Sunday, always the whole week. */
export function periodOf(week: Day, _today?: Day): { week: Day; end: Day } {
  return { week, end: week + 6 };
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

/** A goal's light as a Slack emoji. */
const SLACK_LIGHT: Record<Light, string> = { red: ':red_circle:', amber: ':large_yellow_circle:', green: ':large_green_circle:', none: ':white_circle:' };

/** A sentence: trimmed, with a full stop unless it already ends in punctuation. */
function sentence(t: string): string {
  const s = t.trim();
  return !s ? '' : /[.!?…:)]$/.test(s) ? s : `${s}.`;
}

/** "A", "A and B", "A, B and C". */
function list(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
}

/**
 * A line of the report, short: its first sentence, and for a problem what we need. What we're doing about it and the
 * rest stay behind the link.
 */
function itemProse(it: ReportItem): string {
  const first = sentence(bare(it.text));
  if (it.move) {
    const m = it.move;
    return m.tone === 'reached' ? `${m.what} reached ${m.to}.` : `${m.what} moved ${m.from ? `from ${m.from} ` : ''}to ${m.to}${m.shift ? ` (${m.shift.toLowerCase()})` : ''}.`;
  }
  if (it.kind === 'problem') return `:warning: ${first}${it.need ? ` *Needs:* ${sentence(bare(it.need))}` : ''}`;
  if (it.kind === 'risk') return `Risk: ${first}`;
  if (it.kind === 'decided') return `Decided: ${first}`;
  return first;
}

/**
 * The report for Slack, written like an update a person would post: a short opening on where the week went, then a
 * section per goal (its light as an emoji, its name in capitals) with a line per initiative, then the
 * smaller things off the roadmap. Goals with nothing logged get one line at the end. Short, for skimming: each line
 * is its first sentence, and the link under the opening has the rest.
 */
export function reportText(doc: Doc, report: GoalReport, opts: { link?: string } = {}): string {
  const size = (g: ReportGoal) => g.groups.reduce((n, x) => n + x.items.length, 0);
  const logged = report.goals.filter((g) => g.groups.length);
  const quiet = report.goals.filter((g) => !g.groups.length);
  const all = [...logged, ...report.offRoadmap];
  const out: string[] = [];

  // The opening: where most of the week went, and what needs attention.
  const busiest = [...all].sort((a, b) => size(b) - size(a)).filter((g) => size(g) > 0);
  const top = busiest.slice(0, 2).map((g) => `*${g.name}*`);
  const rest = busiest.slice(2, 4).map((g) => g.name);
  const when = rangeLabel(report.week, report.end);
  if (!top.length) out.push(`Nothing was logged for ${when}.`);
  else {
    let open = `This week (${when}) was mostly ${list(top)}`;
    open += rest.length ? `. ${list(rest)} took most of what was left.` : '.';
    const hot = logged.filter((g) => g.light === 'red' || g.light === 'amber');
    if (hot.length) open += ` Needs attention: ${list(hot.map((g) => `*${g.name}*`))}.`;
    out.push(open);
  }
  const dates = dateChangesSummary(report.dateChanges ?? []);
  if (dates) out.push(dates);
  if (opts.link) out.push(`Details: ${opts.link}`);

  // A section per goal: its light and name, then a line per initiative that starts with the initiative's name.
  const section = (g: ReportGoal) => {
    out.push('', `${SLACK_LIGHT[g.light ?? 'none']} *${g.name.toUpperCase()}*`);
    for (const grp of g.groups) {
      const lines = grp.items.map(itemProse).filter(Boolean);
      if (!lines.length) continue;
      if (grp.name && grp.id !== 'other') out.push(`*${grp.name}*: ${lines.join(' ')}`);
      else for (const l of lines) out.push(l);
    }
  };
  logged.forEach(section);

  if (report.offRoadmap.length) {
    out.push('', 'Other smaller things:');
    for (const t of report.offRoadmap) {
      const lines = t.groups.flatMap((x) => x.items).map(itemProse).filter(Boolean);
      if (lines.length) out.push(`• *${t.name}*: ${lines.join(' ')}`);
    }
  }
  if (quiet.length) out.push('', `_No update this week on ${list(quiet.map((g) => g.name))}._`);
  return out.join('\n');
}
