import type { Day } from './dates';
import type { Issue } from './checks';
import { type Assessment, type WeekEntry, assessInitiative, bare, weekEntries, weekOf } from './weekly';
import { MONTHS, ymd } from './dates';
import { describeDateChange } from './changes';
import { linkParts, plainText, slackLinks } from './links';
import { type AreaCall, type Curation, type Note, needsWhy, STATUS_NAMES, readSent, sentWeekOf, type NoteSource, type UpdateStatus, isConcern, readNotes, reportRef } from './worklog';
import { type Ask, type Release, asks as asksOf, callsFor, inBrief, releasePath, releases as releasesOf, reviewedInitiatives, shortDay, suggestCall, worse } from './review';
import { docToday } from './parse';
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
export const REPORT_KINDS: ReportKind[] = ['delivered', 'problem', 'risk', 'waiting', 'unclear', 'decided', 'moved', 'reached', 'happened'];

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
  /** Who is asked, and by when, as the review says. */
  askTo?: string;
  askBy?: string;
  context?: string;
  sources: NoteSource[];
  move?: WeekEntry['move'];
  noteLine?: number;
  /** In the report for leaders; the rest stays in the log. */
  brief: boolean;
  /** What the person chose for it: always in the report, or the log only. Unset: the report decided. */
  choice?: 'in' | 'out';
  /** Its name in the review: what `say`, `keep` and `drop` refer to. */
  ref: string;
  /** What the log says, when the review put it in other words (then `text` is the review's). */
  logged?: string;
  /** Added in the review (its index there): it isn't in the log. */
  added?: number;
}

/** An initiative's light in a report: the one chosen in the review, else the app's suggestion. */
export interface InitiativeLine {
  id: string;
  name: string;
  status: UpdateStatus;
  chosen: boolean;
  /** What leaders should hear, as written in the review. */
  message?: string;
  /** What the app suggests, and why. */
  suggested: Assessment;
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
  /** An archived goal: what was logged about it still shows, but it has no area line and needs no call. */
  archived?: boolean;
  /** Null for a topic that isn't on the roadmap. */
  light: Light | null;
  /** Why it has its light, in a sentence or two. */
  why: string;
  groups: ReportGroup[];
  counts: Partial<Record<ReportKind, number>>;
  /** Its initiatives that get a light (open work, or something logged), with the light. Empty for a topic. */
  initiatives: InitiativeLine[];
  /** A goal of the roadmap: what the reviewer confirmed for it (light, why), if they did. */
  call?: AreaCall;
  /** What the app suggests for it: the light from its initiatives, and why. */
  suggested?: AreaCall & { by?: 'agent' };
  /** A goal's launches still to come: its own, and others' that count toward it too (`also`). */
  launches?: Release[];
  /** Its light in the reports posted before this week, oldest first (at most 8). */
  history?: Array<{ week: Day; status: UpdateStatus; why?: string }>;
}

export interface GoalReport {
  /** The Monday of the week. */
  week: Day;
  /** Its last day: the Sunday, or later for a report that runs on into the next week (a Monday's report). */
  end: Day;
  goals: ReportGoal[];
  offRoadmap: ReportGoal[];
  /** The date changes of work a launch waits on (later, not earlier), biggest slips first. A launch's own move is in its release. */
  dateChanges: ReportDateChange[];
  /** The same date changes, one entry for each reason they share, so a slip with one cause reads as one line. */
  dateGroups: DateGroup[];
  /** What the review chose to say, add and leave out (from its `review` or `ready` line). */
  curation: Curation;
  /** Groups of date changes the review left out. */
  droppedDates: DateGroup[];
  /** Date changes left out: earlier, or of work no launch waits on. */
  moreDates: number;
  /** The last day its dates and releases look at: the day it was sent, today while next week is under way, else its Sunday. */
  through: Day;
  headline?: string;
  summary?: string;
  /** Marked as sent (on that day). */
  sentOn?: Day;
  /** The person has reviewed it: chosen lights, a headline or a summary. */
  reviewed: boolean;
  releases: Release[];
  /** What needs leaders: open problems that say what would help. */
  asks: Ask[];
  /** What was logged and stays in the log, with where it would go. */
  logOnly: Array<{ goal: string; item: ReportItem }>;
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

/** Date changes that moved for the same reason (or, without one, the same initiative's), told as one. */
export interface DateGroup {
  key: string;
  /** Why they moved, as logged. */
  reason?: string;
  /** What moved, short: "Payments LITE: Spike and Build; Employee cards: Graph API". */
  what: string;
  /** "Up to 25 days later", or the one change's own words. */
  shift: string;
  tone: 'later' | 'earlier' | 'same';
  changes: ReportDateChange[];
  /** Its name in the review. */
  ref: string;
  /** The reason as logged, when the review put it in other words. */
  logged?: string;
}

/** Groups date changes by the reason they give; ones without a reason, by their initiative. Biggest slips first. */
export function dateGroups(changes: ReportDateChange[]): DateGroup[] {
  const norm = (r: string) => r.trim().replace(/[.\s]+$/, '').toLowerCase();
  const groups = new Map<string, ReportDateChange[]>();
  for (const c of changes) {
    const k = c.reason?.trim() ? `why:${norm(c.reason)}` : `ini:${c.initiative ?? c.title}`;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const span = (n: number) => (n % 7 === 0 ? `${n / 7} week${n === 7 ? '' : 's'}` : `${n} day${n === 1 ? '' : 's'}`);
  const out: DateGroup[] = [];
  for (const [key, cs] of groups) {
    // "Payments LITE: Spike and Build": a phase named after its initiative is shown by the rest of its name.
    const byIni = new Map<string, string[]>();
    for (const c of cs) {
      const ini = c.initiative ?? '';
      const short = ini && c.title.startsWith(`${ini} `) ? c.title.slice(ini.length + 1) : c.title;
      byIni.set(ini, [...(byIni.get(ini) ?? []), short]);
    }
    const what = [...byIni].map(([ini, names]) => (ini ? `${ini}: ${list(names)}` : list(names))).join('; ');
    const later = cs.filter((c) => c.tone === 'later');
    const most = Math.max(0, ...later.map((c) => c.days));
    const tone = later.length ? 'later' : cs.some((c) => c.tone === 'earlier') ? 'earlier' : 'same';
    const shift = cs.length === 1 ? cs[0]!.shift
      : most > 0 ? `${later.some((c) => c.days !== most) || later.length < cs.length ? 'Up to ' : ''}${span(most)} later`
        : tone === 'earlier' ? 'Earlier' : 'Reshaped';
    out.push({ key, ref: reportRef(key), ...(cs[0]!.reason ? { reason: cs[0]!.reason } : {}), what, shift, tone, changes: cs });
  }
  return out.sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone]
    || Math.max(0, ...b.changes.map((c) => c.days)) - Math.max(0, ...a.changes.map((c) => c.days)));
}

const LIGHT_OF = { 'at-risk': 'red', watch: 'amber', 'on-track': 'green', done: 'green' } as const;
const RANK: Record<Light, number> = { none: 0, green: 1, amber: 2, red: 3 };

function itemOfEntry(e: WeekEntry, brief: boolean, choice?: 'in' | 'out'): ReportItem {
  return {
    key: e.key, kind: e.kind, text: e.text, on: e.on, carried: false, by: e.by, doing: e.doing, need: e.need,
    context: e.context, sources: e.sources ?? [], move: e.move, noteLine: e.noteLine, brief, ...(choice ? { choice } : {}), ref: reportRef(e.key),
  };
}

function itemOfNote(n: Note, brief: boolean): ReportItem {
  return {
    key: `note:${n.on}:${n.kind}:${n.text.slice(0, 48)}`, kind: n.kind, text: n.text, on: n.on, carried: true, by: n.by,
    doing: n.doing, need: n.need, context: n.context, sources: n.sources ?? [], noteLine: n.line, brief, ...(n.report ? { choice: n.report } : {}),
    ref: reportRef(`note:${n.on}:${n.kind}:${n.text.slice(0, 48)}`),
  };
}

/** The review's say on a line: in or out, and in its words. The log keeps what it says. */
function curate(it: ReportItem, cur: Curation | undefined): ReportItem {
  const pick = cur?.pick?.[it.ref];
  const say = cur?.say?.[it.ref];
  const need = cur?.need?.[it.ref];
  const ask = cur?.ask?.[it.ref];
  const kind = cur?.kind?.[it.ref];
  return {
    ...it,
    ...(kind ? { kind } : {}),
    ...(ask?.to ? { askTo: ask.to } : {}),
    ...(ask?.by ? { askBy: ask.by } : {}),
    // The review's ask, or none at all when it left the ask empty.
    ...(need !== undefined ? { need: need || undefined } : {}),
    ...(pick ? { brief: pick === 'in', choice: pick } : {}),
    ...(say && say !== it.text ? { text: say, logged: it.text } : {}),
  };
}

/** Where a line goes: an initiative, a whole goal, or a topic off the roadmap. */
type Home = { kind: 'initiative'; id: string } | { kind: 'goal'; id: string } | { kind: 'topic'; name: string };

export function goalReport(doc: Doc, week: Day, issues: Issue[] = [], end: Day = week + 6): GoalReport {
  const entries = weekEntries(doc, week, end);
  const homes: Array<{ home: Home; item: ReportItem }> = [];
  const hasIni = (id?: string) => !!id && doc.initiatives.some((i) => i.id === id);
  const hasGoal = (id?: string) => !!id && doc.visions.some((v) => v.id === id);
  const { review, sent, calls } = callsFor(doc, week);
  const today = docToday(doc);
  // Dates and releases are as of the day it was sent; while the next week is under way, as of today.
  const through = sent && 'on' in review! ? Math.max(end, review.on) : today > end && today <= end + 7 ? today : end;
  const path = releasePath(doc);
  const notes = new Map(readNotes(doc).map((n) => [n.line, n] as const));

  for (const e of entries) {
    if (e.kind === 'happened' && !e.text.trim()) continue;
    const home: Home = e.initiativeId ? { kind: 'initiative', id: e.initiativeId }
      : e.goalId && hasGoal(e.goalId) ? { kind: 'goal', id: e.goalId }
      : { kind: 'topic', name: e.topic ?? e.initiativeName ?? 'Other' };
    const note = e.kind !== 'moved' && e.noteLine !== undefined ? notes.get(e.noteLine) : undefined;
    homes.push({ home, item: itemOfEntry(e, inBrief(doc, e, path, note), note?.report) });
  }
  // Problems and risks from earlier weeks that are still open.
  for (const n of readNotes(doc)) {
    if (!isConcern(n.kind) || n.resolved || n.on >= week) continue;
    const home: Home = hasIni(n.about) ? { kind: 'initiative', id: n.about! }
      : hasGoal(n.goal) && !n.about ? { kind: 'goal', id: n.goal! }
      : { kind: 'topic', name: n.topic ?? n.aboutName ?? 'Other' };
    const brief = n.report ? n.report === 'in' : home.kind !== 'topic' || !!n.need;
    homes.push({ home, item: itemOfNote(n, brief) });
  }

  const cur = review as Curation | undefined;
  for (const h of homes) h.item = curate(h.item, cur);
  // Lines the review added: they aren't in the log, so the report is where they live.
  (cur?.added ?? []).forEach((a, i) => {
    const home: Home = hasIni(a.about) ? { kind: 'initiative', id: a.about! } : hasGoal(a.about) ? { kind: 'goal', id: a.about! }
      // Anything else names a topic of its own, such as Support; '-' leaves it under Other.
      : { kind: 'topic', name: a.about && a.about !== '-' ? a.about : 'Other' };
    homes.push({ home, item: { key: `add:${i}`, ref: `add${i}`, kind: a.kind, text: a.text, on: Math.min(end, today), carried: false, sources: [], brief: true, added: i } });
  });

  const order = (items: ReportItem[]) => [...items].sort((a, b) => REPORT_KINDS.indexOf(a.kind) - REPORT_KINDS.indexOf(b.kind) || a.on - b.on);
  const countOf = (groups: ReportGroup[]) => {
    const c: Partial<Record<ReportKind, number>> = {};
    for (const g of groups) for (const it of g.items) c[it.kind] = (c[it.kind] ?? 0) + 1;
    return c;
  };
  const logOnly: GoalReport['logOnly'] = [];
  const briefOf = (items: ReportItem[], goal: string) => items.filter((it) => (it.brief ? true : (logOnly.push({ goal, item: it }), false)));

  const reviewed = new Set(reviewedInitiatives(doc, entries));
  // Reports posted before this week, oldest first: each area's light as it was posted.
  const past = readSent(doc).filter((p) => sentWeekOf(p) < week).sort((a, b) => sentWeekOf(a) - sentWeekOf(b) || a.on - b.on);
  const goals: ReportGoal[] = doc.visions.map((v) => {
    const groups: ReportGroup[] = [];
    const initiatives: InitiativeLine[] = [];
    for (const ini of v.initiatives) {
      let line: InitiativeLine | undefined;
      if (reviewed.has(ini.id)) {
        const suggested = suggestCall(doc, ini.id, entries, week, issues, end);
        const call = calls[ini.id];
        line = { id: ini.id, name: ini.title, status: call?.status ?? suggested.status, chosen: !!call, ...(call?.message ? { message: call.message } : {}), suggested };
        initiatives.push(line);
      }
      const items = briefOf(homes.filter((h) => h.home.kind === 'initiative' && h.home.id === ini.id).map((h) => h.item), v.title);
      if (!items.length) continue;
      const assessment = line ? { status: line.status, reason: line.message ?? line.suggested.reason } : assessInitiative(doc, ini.id, entries, week, issues, end);
      groups.push({ id: ini.id, name: ini.title, initiativeId: ini.id, assessment, items: order(items) });
    }
    const own = briefOf(homes.filter((h) => h.home.kind === 'goal' && h.home.id === v.id).map((h) => h.item), v.title);
    if (own.length) groups.push({ id: 'other', name: 'Other', items: order(own) });
    // Initiatives with no work yet: a goal whose planned work is done still has them ahead.
    const ahead = v.initiatives.filter((ini) => !ini.items.length).map((ini) => ini.title);
    const derived = initiatives.length ? lightOf(initiatives, groups, ahead) : goalLight(groups);
    const history = past.flatMap((p) => (p.areas?.[v.id] ? [{ week: sentWeekOf(p), status: p.areas[v.id]!.status, ...(p.areas[v.id]!.why ? { why: p.areas[v.id]!.why } : {}) }] : [])).slice(-8);
    const suggestedStatus = STATUS_OF_LIGHT[derived.light];
    const fromAgent = cur?.suggest?.[v.id];
    const suggested: AreaCall & { by?: 'agent' } = fromAgent ? { ...fromAgent, by: 'agent' } : {
      status: suggestedStatus,
      ...(derived.why ? { why: derived.why } : {}),
    };
    const call = cur?.areas?.[v.id];
    // The reviewer's light wins; its reason is theirs, for watch or at risk at least.
    const light = call ? LIGHT_OF_STATUS[call.status] : derived.light;
    const why = call?.why ?? derived.why;
    return { id: v.id, name: v.title, onRoadmap: true, ...(v.archived ? { archived: true } : {}), light, why, groups, counts: countOf(groups), initiatives, ...(call ? { call } : {}), suggested, history };
  });

  // Topics with open problems first, then risks, then the rest, each in the order they were first logged.
  const weight = (name: string) => {
    const kinds = homes.filter((h) => h.home.kind === 'topic' && h.home.name === name).map((h) => h.item.kind);
    return kinds.includes('problem') ? 0 : kinds.includes('risk') ? 1 : 2;
  };
  const topics = [...new Set(homes.filter((h) => h.home.kind === 'topic').map((h) => (h.home as { name: string }).name))]
    .map((name, i) => ({ name, i, w: weight(name) })).sort((a, b) => a.w - b.w || a.i - b.i).map((t) => t.name);
  const offRoadmap: ReportGoal[] = topics.map((name) => {
    const items = briefOf(homes.filter((h) => h.home.kind === 'topic' && h.home.name === name).map((h) => h.item), name);
    const groups = items.length ? [{ id: `topic:${name}`, name: '', items: order(items) }] : [];
    return { id: `topic:${name}`, name, onRoadmap: false, light: null, why: 'Not on the roadmap, so it has no traffic light.', groups, counts: countOf(groups), initiatives: [] };
  }).filter((t) => t.groups.length);

  const allDates = reportDateChanges(doc, week, through);
  const releases = releasesOf(doc, issues, { week, from: week, until: through, calls, ...(cur?.releases ? { launchCalls: cur.releases } : {}) });
  // Each goal's launches, its own and those that count toward it too; one in trouble elsewhere shows in its suggestion.
  const RANK_OF: Record<UpdateStatus, number> = { 'at-risk': 0, watch: 1, 'on-track': 2, done: 3 };
  for (const g of goals) {
    g.launches = releases.filter((r) => !r.done && (r.goal === g.name || r.also?.includes(g.name)));
    const borrowed = g.launches.filter((r) => r.also?.includes(g.name) && r.goal !== g.name);
    const worst = borrowed.filter((r) => r.status !== 'done').sort((a, b) => RANK_OF[a.status] - RANK_OF[b.status])[0];
    if (!worst || !g.suggested || g.suggested.by === 'agent' || RANK_OF[worst.status] >= RANK_OF[g.suggested.status]) continue;
    g.suggested = { ...g.suggested, status: worst.status,
      why: `${g.suggested.why ? `${g.suggested.why} ` : ''}${worst.title}: ${worst.why}` };
    if (!g.call) g.light = LIGHT_OF[worst.status];
  }
  // A launch's own move shows with the releases; here, the work launches wait on.
  const launches = new Set(releases.map((r) => r.id));
  const idOf = (c: ReportDateChange) => c.key.slice(0, c.key.lastIndexOf(':'));
  const onPath = allDates.filter((c) => path.has(idOf(c)) && !launches.has(idOf(c)) && c.tone !== 'earlier');
  // One entry for each reason; the review can say it in other words or leave it out.
  const groups = dateGroups(onPath).filter((g) => cur?.pick?.[g.ref] !== 'out')
    .map((g) => { const say = cur?.say?.[g.ref]; return say && say !== g.reason ? { ...g, reason: say, ...(g.reason ? { logged: g.reason } : {}) } : g; });
  const droppedDates = dateGroups(onPath).filter((g) => cur?.pick?.[g.ref] === 'out');
  const dateChanges = groups.flatMap((g) => g.changes);
  const rv = review as { headline?: string; summary?: string; on?: Day } | undefined;
  return {
    week, end, goals, offRoadmap, dateChanges, dateGroups: groups, droppedDates,
    curation: { ...(cur?.areas ? { areas: cur.areas } : {}), ...(cur?.suggest ? { suggest: cur.suggest } : {}), ...(cur?.releases ? { releases: cur.releases } : {}), ...(cur?.say ? { say: cur.say } : {}), ...(cur?.need ? { need: cur.need } : {}), ...(cur?.ask ? { ask: cur.ask } : {}), ...(cur?.kind ? { kind: cur.kind } : {}), ...(cur?.pick ? { pick: cur.pick } : {}), ...(cur?.added ? { added: cur.added } : {}) }, moreDates: allDates.filter((c) => !launches.has(idOf(c))).length - dateChanges.length, through,
    ...(rv?.headline ? { headline: rv.headline } : {}), ...(rv?.summary ? { summary: rv.summary } : {}),
    ...(sent && rv?.on !== undefined ? { sentOn: rv.on } : {}),
    reviewed: !!review && (Object.keys(calls).length > 0 || !!rv?.headline || !!rv?.summary),
    releases,
    asks: asksOf(doc, through).filter((a) => cur?.pick?.[a.ref] !== 'out').map((a) => {
      const say = cur?.say?.[a.ref];
      return say && say !== a.text ? { ...a, text: say, logged: a.text } : a;
    }),
    logOnly,
  };
}

/** A reason as its first sentence, ending in a full stop. */
const l1 = (s: string) => sentence(bare(s));
const RANK_STATUS: Record<UpdateStatus, number> = { done: 0, 'on-track': 1, watch: 2, 'at-risk': 3 };
const LIGHT_OF_STATUS: Record<UpdateStatus, Light> = { 'at-risk': 'red', watch: 'amber', 'on-track': 'green', done: 'green' };

/** A goal's light from its initiatives' lights (the worst), and why: the lines of the initiatives that make it that colour. */
function lightOf(lines: InitiativeLine[], groups: ReportGroup[], ahead: string[] = []): { light: Light; why: string } {
  const worst = lines.reduce<UpdateStatus>((w, l) => worse(w, l.status), 'done');
  const light = LIGHT_OF_STATUS[worst];
  if (light === 'green') {
    const fromLog = groups.length ? goalLight(groups.filter((g) => !g.initiativeId)) : null;
    if (fromLog && fromLog.light !== 'green' && fromLog.light !== 'none') return fromLog;
    if (worst === 'done' && ahead.length) return { light, why: `${list(lines.map((l) => l.name))} done; ${list(ahead)} still to do.` };
    return { light, why: worst === 'done' ? 'All its work is done.' : 'Every initiative is on track.' };
  }
  // Initiatives with the same reason share one sentence ("A and B: waiting on Legal").
  const byReason = new Map<string, string[]>();
  for (const l of lines.filter((x) => x.status === worst)) {
    const reason = l.message ?? l.suggested.reason;
    byReason.set(reason, [...(byReason.get(reason) ?? []), l.name]);
  }
  const drivers = [...byReason].map(([reason, names]) => `${list(names)}: ${l1(reason)}`);
  return { light, why: drivers.slice(0, 3).join(' ') + (drivers.length > 3 ? ` And ${drivers.length - 3} more.` : '') };
}

const STATUS_OF_LIGHT: Record<Light, UpdateStatus> = { red: 'at-risk', amber: 'watch', green: 'on-track', none: 'on-track' };

/** Areas still to confirm before the report can be posted: no call, or watch or at risk without a reason. */
export function areasToConfirm(report: GoalReport): ReportGoal[] {
  return report.goals.filter((g) => !g.archived).filter((g) => !g.call || (needsWhy(g.call.status) && !g.call.why?.trim()));
}

/** An area's light in the last posted report, when it's not the light it has now; otherwise undefined. */
export function lightChange(g: ReportGoal): UpdateStatus | undefined {
  const now = (g.call ?? g.suggested)?.status;
  const was = g.history?.at(-1)?.status;
  return now && was && was !== now ? was : undefined;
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

/** The most weeks one report covers: weeks without a report of their own beyond this get one each. */
export const MAX_REPORT_WEEKS = 4;

/**
 * Every report period, newest first, from the first week with a log entry or a report to the last full week. A posted
 * report keeps the period it was posted for. The weeks after the last posted report make one report together (up to
 * MAX_REPORT_WEEKS), so skipping a week's report means the next one covers both weeks. Other weeks without a report
 * are a week each. Without a doc, just the last full week.
 */
export function reportPeriods(today: Day, doc?: Doc): Array<{ week: Day; end: Day }> {
  const last = weekOf(today) - 7;
  if (!doc) return [{ week: last, end: last + 6 }];
  const posted = readSent(doc).map((s) => ({ week: sentWeekOf(s), end: s.until ?? sentWeekOf(s) + 6 })).filter((p) => p.week <= last);
  const days = [...readNotes(doc).map((n) => n.on), ...posted.map((p) => p.week)];
  const first = days.length ? Math.min(last, weekOf(Math.min(...days))) : last;
  const out: Array<{ week: Day; end: Day }> = [];
  // After the last posted report: one report, up to the last full week.
  const lastEnd = posted.length ? Math.max(...posted.map((p) => p.end)) : last + 6;
  let w = last;
  // Only once a report has been posted: until then each week stands on its own.
  if (posted.length && lastEnd < last + 6) {
    const start = Math.max(lastEnd + 1, last - 7 * (MAX_REPORT_WEEKS - 1));
    const from = weekOf(start);
    out.push({ week: from, end: last + 6 });
    w = from - 7;
  }
  // Earlier: the posted reports' periods, and a week each for weeks without one.
  for (; w >= first; w -= 7) {
    const p = posted.filter((x) => x.week <= w && w <= x.end).sort((a, b) => b.week - a.week)[0];
    if (p) { if (!out.some((o) => o.week === p.week)) out.push(p); w = p.week; continue; }
    out.push({ week: w, end: w + 6 });
  }
  return out;
}

/**
 * The report a day shows first: from the day after the last posted report to the end of the last full week, so a
 * skipped week goes into the next report. A report is never for part of a week; reports go out the following week.
 */
export function reportPeriod(today: Day, doc?: Doc): { week: Day; end: Day } {
  return reportPeriods(today, doc)[0]!;
}

/** A report's period from its first Monday: a whole week, or longer for a report that covers weeks without their own. */
export function periodOf(week: Day, today?: Day, doc?: Doc): { week: Day; end: Day } {
  const found = today !== undefined && doc ? reportPeriods(today, doc).find((p) => p.week === week) : undefined;
  return found ?? { week, end: week + 6 };
}

/** "this week", or "these 2 weeks" for a report that covers more. */
export function periodWords(week: Day, end: Day): string {
  const n = Math.round((end - week + 1) / 7);
  return n > 1 ? `these ${n} weeks` : 'this week';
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
  delivered: 'Delivered', problem: 'Problem', risk: 'Risk', waiting: 'Waiting', unclear: 'Unclear', decided: 'Decision', moved: 'Date moved', reached: 'Milestone', happened: 'Also',
};
export const LIGHT_NAMES: Record<Light | 'off', string> = { green: 'Green', amber: 'Amber', red: 'Red', none: 'No update', off: 'Not on the roadmap' };

/** One line under a goal's name: the worst open thing, or else the first thing delivered. */
export function goalSummary(g: ReportGoal): string {
  // What the review says about its initiatives comes first: the line of the one in the worst state.
  const said = [...g.initiatives].filter((l) => l.message).sort((a, b) => RANK_STATUS[b.status] - RANK_STATUS[a.status])[0];
  if (said) return sentence(said.message!);
  const items = g.groups.flatMap((x) => x.items);
  const pick = items.find((i) => i.kind === 'problem' && i.need) ?? items.find((i) => i.kind === 'problem') ?? items.find((i) => i.kind === 'risk')
    ?? items.find((i) => i.kind === 'delivered') ?? items[0];
  return pick ? `${bare(pick.text)}.` : 'Nothing logged this week.';
}

/** A goal's light as a Slack emoji. */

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

const STATUS_EMOJI: Record<UpdateStatus, string> = { 'at-risk': ':red_circle:', watch: ':large_yellow_circle:', 'on-track': ':large_green_circle:', done: ':white_check_mark:' };

/** "N more in the log": what the report leaves out. */
export function logOnlySummary(report: GoalReport): string {
  const n = report.logOnly.length + report.moreDates;
  return n ? `${n} more thing${n === 1 ? '' : 's'} in the log.` : '';
}

/** Kinds that count as progress: something delivered, reached or decided, or that happened. */
const PROGRESS: ReportKind[] = ['delivered', 'reached', 'decided', 'happened'];

/** A concern in the report: a blocker or risk, in an area, and whether it's new since last week. */
export interface Concern {
  area: string;
  item: ReportItem;
  isNew: boolean;
  /** Days since it was logged, up to the end of the week: how long it has been in the way. */
  days: number;
}

/**
 * The report as three questions leaders ask: what progressed in each area, what's new that is blocked, at risk or
 * needs help, and whether release dates changed.
 */
export function reportSections(report: GoalReport): {
  progress: Array<{ goal: ReportGoal; items: Array<{ name: string; item: ReportItem }> }>;
  concerns: Concern[];
  /** Releases whose date changed, or that aren't on track. */
  changed: Release[];
  /** The rest: on track, same date. */
  unchanged: Release[];
} {
  const named = (g: ReportGoal) => g.groups.flatMap((grp) => grp.items.map((item) => ({ name: grp.name && grp.id !== 'other' ? grp.name : g.name, item })));
  const progress = report.goals.map((goal) => ({ goal, items: named(goal).filter((x) => PROGRESS.includes(x.item.kind)) }));
  const concerns = [...report.goals, ...report.offRoadmap].flatMap((g) => named(g).filter((x) => isConcern(x.item.kind))
    .map((x) => ({ area: x.name, item: x.item, isNew: !x.item.carried, days: Math.max(0, report.end - x.item.on) })));
  // New first; blockers before risks; ones that need help before the rest.
  concerns.sort((a, b) => Number(b.isNew) - Number(a.isNew) || Number(b.item.kind === 'problem') - Number(a.item.kind === 'problem') || Number(!!b.item.need) - Number(!!a.item.need));
  // A release gets its own line when its date changed, or when it isn't on track: leaders should hear why.
  const said = (r: Release) => r.was !== undefined || !!r.isNew || r.status === 'at-risk' || r.status === 'watch';
  const changed = report.releases.filter(said);
  const unchanged = report.releases.filter((r) => !said(r));
  return { progress, concerns, changed, unchanged };
}

/** A date that changed, as the report tells it: a launch, or the work launches wait on (several, when they moved for one reason). */
export interface BriefDate {
  key: string;
  /** A launch's id, or a group of work's ref: what the review rephrases or leaves out. */
  launchId?: string;
  ref?: string;
  what: string;
  /** The dates, when it is one thing that moved: "14 Dec" → "1 Feb". */
  was?: string;
  now?: string;
  /** "7 weeks later", "Up to 25 days later". */
  shift: string;
  tone: 'later' | 'earlier' | 'same';
  why: string;
  /** What the log said, when the review put it in other words. */
  logged?: string;
  changes?: ReportDateChange[];
}

/**
 * The report as short as it can be: what we did, what is in the way (asking leaders for help, or just so they know),
 * and the dates that changed. The rest stays in the log.
 */
export interface ReportBrief {
  done: Array<{ area: string; item: ReportItem }>;
  /** In the way and asking leaders for something (`need`). */
  help: Concern[];
  /** In the way, just so they know: blocked, at risk or unclear. */
  fyi: Concern[];
  dates: BriefDate[];
  /** Launches still to come that kept their date. */
  kept: Release[];
}

export function reportBrief(report: GoalReport): ReportBrief {
  const { progress, concerns } = reportSections(report);
  const named = (g: ReportGoal) => g.groups.flatMap((grp) => grp.items.map((item) => ({ name: g.onRoadmap && grp.name && grp.id !== 'other' ? grp.name : g.name, item })));
  const done = [
    ...progress.flatMap(({ goal, items }) => items.map((x) => ({ area: goal.name, item: x.item }))),
    ...report.offRoadmap.flatMap((g) => named(g).filter((x) => PROGRESS.includes(x.item.kind)).map((x) => ({ area: g.name, item: x.item }))),
  ];
  const moved: BriefDate[] = report.releases.filter((r) => r.was !== undefined).map((r) => ({
    key: `launch:${r.id}`, launchId: r.id, what: r.title, was: shortDay(r.was!), now: r.date, shift: r.shift ?? '', tone: r.tone ?? 'same', why: r.why,
  }));
  const work: BriefDate[] = report.dateGroups.map((g) => {
    const one = g.changes.length === 1 ? g.changes[0]! : undefined;
    return {
      key: g.key, ref: g.ref, what: g.what, ...(one ? { was: one.from, now: one.to } : {}), shift: g.shift, tone: g.tone, why: g.reason ?? '',
      ...(g.logged ? { logged: g.logged } : {}), changes: g.changes,
    };
  });
  return {
    done,
    help: concerns.filter((c) => !!c.item.need),
    fyi: concerns.filter((c) => !c.item.need),
    dates: [...moved, ...work],
    kept: report.releases.filter((r) => !r.done && r.was === undefined && !r.isNew),
  };
}

/** "Open 11 days": how long something has been in the way, once it is more than a few days. Empty while it's new. */
export function openFor(c: Pick<Concern, 'isNew' | 'days'>): string {
  return c.isNew || c.days < 3 ? '' : `open ${c.days} days`;
}

/** Who is asked and by when: "CTO, by Fri 18 Dec". */
export function askWho(it: Pick<ReportItem, 'askTo' | 'askBy'>): string {
  return [it.askTo, it.askBy ? `by ${it.askBy}` : ''].filter(Boolean).join(', ');
}

/** What each kind of thing in the way is called in the report. */
export const WAY_NAMES: Record<string, string> = { problem: 'Blocked', risk: 'Risk', waiting: 'Waiting', unclear: 'Unclear' };

/** What we did, one entry an area, in the order the areas first come. */
export function doneByArea(b: ReportBrief): Array<{ area: string; items: ReportItem[] }> {
  const out: Array<{ area: string; items: ReportItem[] }> = [];
  for (const { area, item } of b.done) {
    const at = out.find((x) => x.area === area);
    if (at) at.items.push(item); else out.push({ area, items: [item] });
  }
  return out;
}

/** "4 done · 2 need your help · 3 to know about · 1 launch moved": the report at a glance. */
export function briefCounts(b: ReportBrief): string[] {
  const n = (k: number, one: string, many = one) => (k ? `${k} ${k === 1 ? one : many}` : '');
  const launches = b.dates.filter((d) => d.launchId).length;
  return [n(b.done.length, 'thing done', 'things done'), n(b.help.length, 'needs your help', 'need your help'), n(b.fyi.length, 'to know about'),
    n(launches, 'launch moved', 'launches moved')].filter(Boolean);
}

/** Releases that say the same thing (light, date change, why) as one row: four launches waiting on one approval read once. */
export interface ReleaseRow {
  status: UpdateStatus;
  releases: Release[];
  why: string;
  /** What happened to the dates: "14 Dec → 1 Feb (7 weeks later)", or "no change" for launches that kept theirs. */
  change: string;
  /** "BECS AU/NZ 1 Feb, Employee cards 24 Feb": the launches, each with its date when it kept it. */
  what: string;
}
export function releaseRows(rs: Release[]): ReleaseRow[] {
  const rows: ReleaseRow[] = [];
  for (const r of rs) {
    const moved = r.was !== undefined;
    const change = moved ? `${shortDay(r.was!)} → ${r.date} (${r.shift})` : r.isNew ? 'new' : 'no change';
    const row = rows.find((x) => x.status === r.status && x.why === r.why && x.change === change && (!moved || x.releases.length === 0));
    if (row) row.releases.push(r); else rows.push({ status: r.status, releases: [r], why: r.why, change, what: '' });
  }
  for (const row of rows) {
    const dated = (r: Release) => `${r.done ? 'launched ' : ''}${r.date}`;
    const oneDate = new Set(row.releases.map(dated)).size === 1;
    row.what = row.change.includes('→') ? row.releases.map((r) => r.title).join(', ')
      : oneDate ? `${row.releases.map((r) => r.title).join(', ')} ${dated(row.releases[0]!)}`
      : row.releases.map((r) => `${r.title} ${dated(r)}`).join(', ');
  }
  // Most urgent first.
  const rank: Record<UpdateStatus, number> = { 'at-risk': 0, watch: 1, 'on-track': 2, done: 3 };
  return rows.sort((a, b) => rank[a.status] - rank[b.status] || a.releases[0]!.day - b.releases[0]!.day);
}

/** "Matching & Request paperwork: build done; Billing: direct debit billing live", or that nothing was logged. */
export function progressLine(items: Array<{ name: string; item: ReportItem }>, shown = 2): string {
  if (!items.length) return 'No progress logged this week.';
  const lines = items.slice(0, shown).map((x) => `${x.name}: ${itemProse(x.item).replace(/^Decided: /, 'decided: ')}`);
  return lines.join(' ') + (items.length > shown ? ` And ${items.length - shown} more.` : '');
}

const LIGHT_EMOJI: Record<Light, string> = { red: ':red_circle:', amber: ':large_yellow_circle:', green: ':large_green_circle:', none: ':white_circle:' };

/**
 * The report as a Slack message, answering three questions: progress in each area, risks, blockers and help needed,
 * and changes to the release schedule. The rest is behind the link.
 */
/** The parts of the report one can leave out when sharing it. */
export type ShareSection = 'areas' | 'done' | 'help' | 'fyi' | 'dates';
export const SHARE_SECTIONS: Array<{ id: ShareSection; name: string }> = [
  { id: 'areas', name: 'Where each area is' },
  { id: 'done', name: 'What we did' },
  { id: 'help', name: 'We need your help' },
  { id: 'fyi', name: 'To know about' },
  { id: 'dates', name: 'Launch dates' },
];
/** Whether a share shows a section: every section unless a list is given. */
export const shows = (sections: readonly ShareSection[] | undefined, s: ShareSection) => !sections || sections.includes(s);

/** The Slack post itself: the plan's name and the link, with the picture attached. The report goes in its thread. */
export function reportPost(doc: Doc, opts: { link?: string } = {}): string {
  return [`*${(doc.title ?? 'Plan').toUpperCase()}*`, ...(opts.link ? [`Full report: ${opts.link}`] : [])].join('\n');
}

/**
 * The report as a reply in the post's thread, as blocks: lines and bulleted lists under headings in capitals. Text in
 * them marks bold `*…*`, struck `~…~` and links `[words](url)`; each way of copying writes those its own way.
 */
type Inline = string;
export type ReplyBlock =
  | { kind: 'heading'; text: Inline }
  | { kind: 'lines'; lines: Inline[] }
  | { kind: 'list'; items: Array<{ text: Inline; sub?: Inline[] }> };

const DOTS: Record<UpdateStatus, { code: string; char: string }> = {
  'at-risk': { code: ':large_orange_circle:', char: '🟠' }, watch: { code: ':large_yellow_circle:', char: '🟡' },
  'on-track': { code: ':large_green_circle:', char: '🟢' }, done: { code: ':white_check_mark:', char: '✅' },
};

export function reportReply(report: GoalReport, opts: { link?: string; sections?: readonly ShareSection[] } = {}): ReplyBlock[] {
  const out: ReplyBlock[] = [];
  if (opts.link) out.push({ kind: 'lines', lines: [`[Full report](${opts.link})`] });
  const brief = reportBrief(report);
  const { done, dates, kept } = brief;
  const on = (x: ShareSection) => shows(opts.sections, x);
  const help = on('help') ? brief.help : [];
  const fyi = on('fyi') ? brief.fyi : [];

  // Each area at a glance, most at risk first.
  const areas = on('areas') ? areaOverview(report) : [];
  if (areas.length) {
    out.push({ kind: 'heading', text: 'Where each area is?' });
    out.push({ kind: 'lines', lines: areas.map((a) => `{dot:${a.status}} *${a.name}${a.was ? ` (was ${STATUS_NAMES[a.was].toLowerCase()})` : ''}${a.next ? ` · next launch ${a.next.date}` : ''}:* ${sentence(a.why)}`) });
  }

  if (on('done')) {
    out.push({ kind: 'heading', text: 'What we did?' });
    const said = (item: ReportItem) => `${item.kind === 'decided' ? 'Decided: ' : ''}${sentence(item.text)}`;
    if (!done.length) out.push({ kind: 'lines', lines: [`Nothing delivered or decided ${periodWords(report.week, report.end)}.`] });
    else out.push({ kind: 'list', items: doneByArea(brief).map(({ area, items }) => (items.length === 1 ? { text: `${area}: ${said(items[0]!)}` } : { text: area, sub: items.map(said) })) });
  }

  if (help.length) {
    out.push({ kind: 'heading', text: 'We need your help?' });
    out.push({ kind: 'list', items: help.map((c) => {
      const who = askWho(c.item);
      const open = openFor(c);
      return { text: `*${c.area}${open ? ` (${open})` : ''}:* ${sentence(c.item.text)} Ask${who ? ` (${who})` : ''}: ${sentence(c.item.need!)}` };
    }) });
  }
  if (fyi.length) {
    out.push({ kind: 'heading', text: 'To know about' });
    out.push({ kind: 'list', items: fyi.map((c) => {
      const open = openFor(c);
      return { text: `*${c.area} · ${WAY_NAMES[c.item.kind] ?? 'Risk'}:* ${sentence(c.item.text)}${open ? ` (${open})` : ''}` };
    }) });
  }
  if (on('help') && on('fyi') && !help.length && !fyi.length) out.push({ kind: 'lines', lines: [`Nothing in the way ${periodWords(report.week, report.end)}.`] });

  if (on('dates')) {
    out.push({ kind: 'heading', text: 'Launch dates' });
    if (!dates.length) out.push({ kind: 'lines', lines: [kept.length ? 'Every launch keeps its date.' : 'No dates changed.'] });
    else out.push({ kind: 'list', items: dates.map((d) => {
      const when = d.was && d.now ? `~${d.was}~ → ${d.now}` : d.shift.toLowerCase();
      return { text: d.why ? `*${d.what} ${when}:* ${sentence(d.why)}` : `*${d.what} ${when}*` };
    }) });
    const tail: string[] = [];
    if (dates.length && kept.length) tail.push(`Every other launch keeps its date: ${kept.map((r) => `${r.title} ${r.date}`).join(', ')}.`);
    const moved = workMoved(report);
    if (moved.length) tail.push(`${moved.length === 1 ? '1 phase of work' : `${moved.length} phases of work`} also moved without moving a launch.`);
    if (tail.length) out.push({ kind: 'lines', lines: [tail.join(' ')] });
  }
  return out;
}

/** The reply as Slack's own text (for the API, or a place that reads it): `*bold*`, `<url|words>`, emoji codes. */
export function reportText(_doc: Doc, report: GoalReport, opts: { link?: string; sections?: readonly ShareSection[] } = {}): string {
  const dot = (s: string) => s.replace(/\{dot:([a-z-]+)\}/g, (_, k: UpdateStatus) => DOTS[k]?.code ?? '');
  const out: string[] = [];
  for (const b of reportReply(report, opts)) {
    if (b.kind === 'heading') out.push('', `*${b.text.toUpperCase()}*`);
    else if (b.kind === 'lines') out.push(...b.lines.map(dot));
    else for (const it of b.items) out.push(`• ${dot(it.text)}`, ...(it.sub ?? []).map((x) => `    ◦ ${dot(x)}`));
  }
  return slackLinks(out.join('\n').replace(/^\n+/, ''));
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** One line of the reply as HTML: bold, struck, links and the coloured dots as emoji. */
function inlineHtml(s: string): string {
  return linkParts(s).map((p) => {
    const t = escHtml(p.text)
      .replace(/\{dot:([a-z-]+)\}/g, (_, k: UpdateStatus) => DOTS[k]?.char ?? '')
      .replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
      .replace(/~([^~\n]+)~/g, '<s>$1</s>');
    return p.href ? `<a href="${escHtml(p.href)}">${t}</a>` : t;
  }).join('');
}

/**
 * The reply as rich text, for pasting into Slack's message box: it keeps bold, links and bulleted lists, which it
 * doesn't read from Slack's own text.
 */
export function reportHtml(report: GoalReport, opts: { link?: string; sections?: readonly ShareSection[] } = {}): string {
  return reportReply(report, opts).map((b) => {
    if (b.kind === 'heading') return `<p><b>${escHtml(b.text.toUpperCase())}</b></p>`;
    if (b.kind === 'lines') return `<p>${b.lines.map(inlineHtml).join('<br>')}</p>`;
    return `<ul>${b.items.map((it) => `<li>${inlineHtml(it.text)}${it.sub?.length ? `<ul>${it.sub.map((x) => `<li>${inlineHtml(x)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ul>`;
  }).join('');
}

/** The reply as plain words, for a place that takes no formatting: links as their words, dots as emoji. */
export function reportPlain(report: GoalReport, opts: { link?: string; sections?: readonly ShareSection[] } = {}): string {
  const line = (s: string) => plainText(s).replace(/\{dot:([a-z-]+)\}/g, (_, k: UpdateStatus) => DOTS[k]?.char ?? '').replace(/\*([^*\n]+)\*/g, '$1').replace(/~([^~\n]+)~/g, '$1');
  const out: string[] = opts.link ? [`Full report: ${opts.link}`] : [];
  for (const b of reportReply(report, { ...opts, link: undefined })) {
    if (b.kind === 'heading') out.push('', b.text.toUpperCase(), '');
    else if (b.kind === 'lines') out.push(...b.lines.map(line));
    else for (const it of b.items) out.push(`• ${line(it.text)}`, ...(it.sub ?? []).map((x) => `    ◦ ${line(x)}`));
  }
  return out.join('\n').replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n');
}

/** An area (a goal of the roadmap) at a glance: its light (and the one it had in the last posted report, if that's different), its next launch and where it is. */
export interface AreaLine {
  id: string;
  name: string;
  status: UpdateStatus;
  /** Its light in the last posted report, when it has changed since. */
  was?: UpdateStatus;
  /** Where it is, in a sentence or two: the review's words for it, else why it has its light. */
  why: string;
  next?: { title: string; date: string };
}

const SEVERITY: UpdateStatus[] = ['at-risk', 'watch', 'on-track', 'done'];
/** 1 when an area's light is worse than in the last posted report. */
const worsened = (a: AreaLine) => (a.was && SEVERITY.indexOf(a.status) < SEVERITY.indexOf(a.was) ? 1 : 0);

/** The areas the team works on, most at risk first; among the same light, ones that got worse first. */
export function areaOverview(report: GoalReport): AreaLine[] {
  return report.goals.filter((g) => g.onRoadmap && !g.archived).map((g) => {
    const call = g.call ?? g.suggested;
    const next = (g.launches ?? []).filter((l) => !l.done).sort((a, b) => a.day - b.day)[0];
    return {
      id: g.id, name: g.name, status: call?.status ?? 'on-track', why: call?.why ?? g.why,
      ...(lightChange(g) ? { was: lightChange(g) } : {}),
      ...(next ? { next: { title: next.title, date: next.date } } : {}),
    };
  }).sort((a, b) => SEVERITY.indexOf(a.status) - SEVERITY.indexOf(b.status) || worsened(b) - worsened(a));
}

/** Work whose dates moved in the week without moving a launch: every logged move, whatever the review kept. */
export function workMoved(report: GoalReport): Array<{ key: string; what: string; from: string; to: string; shift: string }> {
  const seen = new Set<string>();
  const out: Array<{ key: string; what: string; from: string; to: string; shift: string }> = [];
  const items = [...report.goals, ...report.offRoadmap].flatMap((g) => g.groups.flatMap((x) => x.items)).concat(report.logOnly.map((x) => x.item));
  for (const it of items) {
    if (!it.move || seen.has(it.key)) continue;
    seen.add(it.key);
    out.push({ key: it.key, what: it.move.what, from: it.move.from ?? '', to: it.move.to, shift: it.move.shift ?? '' });
  }
  return out;
}
