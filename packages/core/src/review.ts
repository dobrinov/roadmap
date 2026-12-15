import { type Day, MONTHS, ymd } from './dates';
import { type Issue, blockedItems, countable, isEvent, itemTitle, predecessors } from './checks';
import { type Assessment, type WeekEntry, assessInitiative, bare, lastSentBefore } from './weekly';
import { type InitiativeCall, type Note, type Review, type SentUpdate, type UpdateStatus, isConcern, readNotes, reportRef, reviewFor, sentFor } from './worklog';
import type { Doc, Item } from './types';

/**
 * The weekly review: what leaders get from a week. A person reviews it before it goes out: they pick each
 * initiative's light (the app suggests one, and says why) and write in a line what leaders should hear, choose which
 * log entries go in, and write a headline. The report then leads with the releases, what needs leaders' attention, and
 * only what was delivered or is in the way. Everything else stays in the log.
 */

const RANK: Record<UpdateStatus, number> = { done: 0, 'on-track': 1, watch: 2, 'at-risk': 3 };
export const worse = (a: UpdateStatus, b: UpdateStatus): UpdateStatus => (RANK[b] > RANK[a] ? b : a);

/** "24 Feb", with the year only when it's more than about ten months from `ref`, so it can't be read as another year. */
export function shortDay(day: Day, ref?: Day): string {
  const d = ymd(day);
  return `${d.date} ${MONTHS[d.month0]}${ref !== undefined && Math.abs(day - ref) > 300 ? ` ${d.year}` : ''}`;
}

/** Launches: the milestones of initiatives customers will hear about (not `internal`). */
export function launchesOf(doc: Doc): Item[] {
  const internal = new Set(doc.initiatives.filter((i) => i.internal).map((i) => i.id));
  return doc.items.filter((it) => doc.phaseById.get(it.phase)?.style === 'milestone' && !internal.has(it.initiativeId));
}

/** Everything a piece of work waits on, all the way back (its `after` links, or the work before it on its initiative). */
export function upstreamOf(doc: Doc, it: Item): Item[] {
  const seen = new Map<string, Item>();
  const queue = [it];
  while (queue.length) {
    for (const p of predecessors(doc, queue.pop()!)) {
      if (seen.has(p.id) || p.id === it.id) continue;
      seen.set(p.id, p);
      queue.push(p);
    }
  }
  return [...seen.values()];
}

/** Ids of the open work some open launch waits on, the launches included: what a slip of matters to a release. */
export function releasePath(doc: Doc): Set<string> {
  const out = new Set<string>();
  for (const l of launchesOf(doc)) {
    if (l.done) continue;
    out.add(l.id);
    for (const u of upstreamOf(doc, l)) if (!u.done) out.add(u.id);
  }
  return out;
}

/**
 * A launch's status, suggested from the plan: at risk when it, or work it waits on, is blocked or has an error in
 * plan health (it starts before what it waits on finishes, a fixed date it can't meet), or a problem that needs help
 * is open on that work; watch for a warning (late, in a freeze) or any other open problem or risk on that work.
 */
export function assessLaunch(doc: Doc, launch: Item, issues: Issue[]): Assessment {
  if (launch.done) return { status: 'done', reason: 'it has launched' };
  const chain = [launch, ...upstreamOf(doc, launch).filter((u) => !u.done)];
  const ids = new Set(chain.map((c) => c.id));
  const held = chain.map((c) => blockedItems(doc).get(c.id)).find(Boolean);
  if (held) return { status: 'at-risk', reason: `it waits on ${held.initiative.title}, which is blocked` };
  const mine = countable(issues).filter((i) => i.itemId && ids.has(i.itemId) && i.kind !== 'missing-phase');
  const error = mine.find((i) => i.severity === 'error');
  if (error) return { status: 'at-risk', reason: bare(error.title) };
  const inis = new Set(chain.map((c) => c.initiativeId));
  const open = readNotes(doc).filter((n) => isConcern(n.kind) && !n.resolved && n.about && inis.has(n.about));
  const soon = mine.find((i) => i.atRisk);
  if (soon) return { status: 'at-risk', reason: bare(soon.title) };
  const needy = open.find((n) => n.kind === 'problem' && n.need);
  if (needy) return { status: 'at-risk', reason: `a problem needs help: ${bare(needy.text)}` };
  const warning = mine.find((i) => i.severity === 'warning');
  if (warning) return { status: 'watch', reason: bare(warning.title) };
  const concern = open[0];
  if (concern) return { status: 'watch', reason: `${concern.kind === 'risk' ? 'a risk' : 'an open problem'}: ${bare(concern.text)}` };
  return { status: 'on-track', reason: 'nothing it waits on is late, blocked or at risk' };
}

/** An initiative the review gives a light: it has open work, or something was logged about it in the week. */
export function reviewedInitiatives(doc: Doc, entries: WeekEntry[]): string[] {
  const logged = new Set(entries.map((e) => e.initiativeId).filter(Boolean));
  return doc.initiatives.filter((i) => !i.maybe && (i.items.some((it) => !it.done) || logged.has(i.id))).map((i) => i.id);
}

/** The light the app suggests for an initiative: the worse of what was logged about it and how its launches look. */
export function suggestCall(doc: Doc, initiativeId: string, entries: WeekEntry[], week: Day, issues: Issue[], end: Day = week + 6): Assessment {
  const own = assessInitiative(doc, initiativeId, entries, week, issues, end);
  if (own.status === 'done') return own;
  let best = own;
  for (const l of launchesOf(doc).filter((x) => x.initiativeId === initiativeId)) {
    const a = assessLaunch(doc, l, issues);
    if (RANK[a.status] > RANK[best.status]) best = { status: a.status, reason: `${itemTitle(doc, l)}: ${a.reason}` };
  }
  return best;
}

/** A week's decisions so far: the sent report's, else the review in progress, else nothing. */
export function callsFor(doc: Doc, week: Day): { review?: Review | SentUpdate; sent: boolean; calls: Record<string, InitiativeCall> } {
  const sent = sentFor(doc, week);
  const review = sent ?? reviewFor(doc, week);
  const calls: Record<string, InitiativeCall> = {};
  for (const [id, status] of Object.entries(review?.statuses ?? {})) calls[id] = { status, ...(review?.messages?.[id] ? { message: review.messages[id] } : {}) };
  return { ...(review ? { review } : {}), sent: !!sent, calls };
}

export interface Release {
  /** The launch's id. */
  id: string;
  /** "Employee cards", or "Company cards · UK/CA" when the launch has its own name. */
  title: string;
  initiativeId: string;
  goal?: string;
  day: Day;
  /** "24 Feb", "18 Jan?" (tentative), "when ready · 24 Feb". */
  date: string;
  done: boolean;
  /** The light: the one chosen for its initiative in the review, else the app's suggestion. */
  status: UpdateStatus;
  /** Chosen in the review (true), or the app's suggestion. */
  chosen: boolean;
  /** What leaders should hear: the review's line for its initiative, else why the app suggests its light. */
  why: string;
  /** The app's own view of this launch, whatever was chosen. */
  suggested: Assessment;
  /** Where it was: at the last sent report, else before its date changes logged in the report's window. */
  was?: Day;
  /** "2 weeks later", "3 days earlier". */
  shift?: string;
  tone?: 'later' | 'earlier';
  /** It has no date at the last sent report: new since then. */
  isNew?: boolean;
  /** Other goals it counts toward (`also`), by title. */
  also?: string[];
}

const span = (n: number) => (n % 7 === 0 ? `${n / 7} week${n === 7 ? '' : 's'}` : `${n} day${n === 1 ? '' : 's'}`);

/**
 * The releases a report leads with: every open launch, and the ones that launched in the window, by date. Changes are
 * against the last report sent before this week (the launch dates it kept); launches it didn't know fall back to the
 * date changes logged in the window.
 */
export function releases(doc: Doc, issues: Issue[], opts: { week: Day; from: Day; until: Day; calls: Record<string, InitiativeCall>; snapshot?: Record<string, Day>; launchCalls?: Record<string, { status: UpdateStatus; why?: string }> }): Release[] {
  const last = opts.snapshot ?? lastSentBefore(doc, opts.week)?.launches;
  const out: Release[] = [];
  for (const l of launchesOf(doc)) {
    if (l.done && !(l.start >= opts.from && l.start <= opts.until)) continue;
    const ini = doc.initiatives.find((i) => i.id === l.initiativeId)!;
    const goal = doc.visions.find((v) => v.id === ini.visionId)?.title;
    const own = l.label && l.label.trim().toLowerCase() !== ini.title.trim().toLowerCase() ? l.label.trim() : '';
    const suggested = assessLaunch(doc, l, issues);
    const call = opts.calls[ini.id];
    const date = `${l.ready ? 'when ready · ' : ''}${shortDay(l.start, opts.until)}${l.tentative ? '?' : ''}`;
    // The light chosen for its initiative is as bad as its launches look: one the app sees as fine keeps its own
    // light (an initiative at risk for its APAC launch doesn't make its UK launch red).
    const chosenStatus = call ? (call.status === 'done' ? 'on-track' : call.status) : undefined;
    const ownLight = !!chosenStatus && RANK[suggested.status] < RANK[chosenStatus];
    const status: UpdateStatus = l.done ? 'done' : chosenStatus && !ownLight ? chosenStatus : suggested.status;
    const because = `${suggested.reason[0]!.toUpperCase()}${suggested.reason.slice(1)}.`;
    // A launch's own call in the review wins over its initiative's.
    const own2 = l.done ? undefined : opts.launchCalls?.[l.id];
    const also = (l.also ?? []).map((g) => doc.visions.find((v) => v.id === g)?.title).filter((t): t is string => !!t);
    const r: Release = {
      id: l.id, title: own ? `${ini.title} · ${own}` : ini.title, initiativeId: ini.id, ...(goal ? { goal } : {}),
      day: l.start, date, done: l.done, status: own2?.status ?? status,
      chosen: !!own2 || (!!call && !ownLight), why: l.done ? 'Launched.' : own2?.why ?? (!ownLight && call?.message ? call.message : because), suggested,
      ...(also.length ? { also } : {}),
    };
    let was: Day | undefined = last?.[l.id];
    if (last && was === undefined && Object.keys(last).length) r.isNew = true;
    if (was === undefined) {
      const moves = doc.dateChanges.filter((c) => c.id === l.id && c.on >= opts.from && c.on <= opts.until);
      if (moves.length) was = moves[0]!.from.start;
    }
    if (was !== undefined && was !== l.start) {
      r.was = was;
      const d = l.start - was;
      r.tone = d > 0 ? 'later' : 'earlier';
      r.shift = `${span(Math.abs(d))} ${r.tone}`;
    }
    out.push(r);
  }
  return out.sort((a, b) => a.day - b.day || a.title.localeCompare(b.title));
}

/**
 * Whether a line of the log goes in the report for leaders. What the person chose wins (`inreport`, `logonly`).
 * Otherwise: what was delivered and milestones reached on the roadmap, every decision, problems and risks on the
 * roadmap, problems off it that need someone's help, and date changes of a launch or of work a launch waits on. Events,
 * and what isn't on the roadmap, stay in the log.
 */
export function inBrief(doc: Doc, e: Pick<WeekEntry, 'kind' | 'initiativeId' | 'need' | 'move' | 'key' | 'noteLine'>, path: Set<string>, note?: Pick<Note, 'report'>): boolean {
  if (note?.report) return note.report === 'in';
  const onRoadmap = !!e.initiativeId;
  switch (e.kind) {
    case 'reached': return true;
    case 'decided': return true;
    case 'delivered': return onRoadmap;
    case 'problem': case 'risk': case 'waiting': case 'unclear': return onRoadmap || !!e.need;
    case 'happened': return false;
    case 'moved': {
      const id = e.key.split(':')[2];
      return !!id && path.has(id) && e.move?.tone !== 'earlier';
    }
  }
  return false;
}

export interface Ask {
  key: string;
  /** The line's name in the review (`reportRef` of its note's key). */
  ref: string;
  /** What the log says, when the review put it in other words. */
  logged?: string;
  /** Initiative, goal or topic it is about. */
  about: string;
  /** What would help, from whom. */
  need: string;
  /** The problem or risk itself. */
  text: string;
  /** Logged before the week and still open. */
  since?: Day;
  noteLine: number;
}

/** What needs leaders: every open problem or risk that says what would help, whenever it was logged. */
export function asks(doc: Doc, until: Day): Ask[] {
  return readNotes(doc).filter((n) => isConcern(n.kind) && !n.resolved && n.need && n.on <= until).map((n) => ({
    key: `ask:${n.line}`, ref: reportRef(`note:${n.on}:${n.kind}:${n.text.slice(0, 48)}`),
    about: (n.about && doc.initiatives.find((i) => i.id === n.about)?.title) ?? (n.goal && doc.visions.find((v) => v.id === n.goal)?.title) ?? n.aboutName ?? n.topic ?? 'Other',
    need: n.need!, text: n.text, since: n.on, noteLine: n.line,
  }));
}

/** Launch dates to keep with a sent report: every open launch, as it is now. */
export function launchSnapshot(doc: Doc): Record<string, Day> {
  const out: Record<string, Day> = {};
  for (const l of launchesOf(doc)) if (!l.done && isEvent(doc, l)) out[l.id] = l.start;
  return out;
}
