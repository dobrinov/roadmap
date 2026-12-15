import { type Day, formatDay, formatShort } from './dates';
import { docToday } from './parse';
import type { Doc, Freeze, Initiative, Item, Snooze } from './types';

/**
 * `accepted`: a buffer or dependency warning someone accepted in the file; shown greyed out, never counted.
 * `snoozed`: a problem put aside until a day (`snoozed until … "why"`); greyed out and not counted until then.
 */
export type Severity = 'error' | 'warning' | 'info' | 'note' | 'snoozed' | 'accepted';

export interface Issue {
  id: string;
  severity: Severity;
  kind: 'diagnostic' | 'overdue' | 'stale' | 'dependency' | 'cycle' | 'buffer' | 'missing-phase' | 'blocked' | 'window' | 'freeze';
  title: string;
  detail: string;
  itemId?: string;
  initiativeId?: string;
  line?: number;
  /** An agreed (`fixed`) date that what comes before it can no longer meet. These come first wherever issues are listed. */
  agreed?: boolean;
  /** How late, or how far short, in days: issues of the same severity are listed with the most first. */
  days?: number;
  /** The reason given with `accepted "reason"`, when severity is 'accepted'. */
  accepted?: string;
  /** When and why it was put aside, when severity is 'snoozed'. */
  snoozed?: Snooze;
  /** Company view: the same problem told to the team that causes it (the id of the issue it repeats; not counted twice). */
  causeOf?: string;
  /** A dependency problem: the item whose dates cause it (for an agreed date, the start of the chain). */
  causeItemId?: string;
  /**
   * Not wrong, but at risk: it waits on something that usually takes a range of time (6 to 8 weeks) and starts
   * before that range, so it holds only if that is quicker than usual. A warning, which the review reads as at risk.
   */
  atRisk?: boolean;
}

/**
 * A phase's own name, if it says something: a name that only repeats its initiative's ("Company cards" inside
 * Company cards) counts as none, so the phase shows its type (Build, Beta, …) instead.
 */
export function ownLabel(doc: Doc, it: Item): string | undefined {
  if (!it.label) return undefined;
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();
  return ini && norm(ini.title) === norm(it.label) ? undefined : it.label;
}

export function itemTitle(doc: Doc, it: Item): string {
  const own = ownLabel(doc, it);
  if (own) return own;
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
  const phase = doc.phaseById.get(it.phase)?.name ?? it.phase;
  return ini ? `${ini.title} ${phase}` : phase;
}

/** Items that list `id` in their `after`. */
export function dependentsOf(doc: Doc, id: string): Item[] {
  return doc.items.filter((it) => it.after.includes(id));
}

/**
 * An event: something that happens on one day, drawn as a diamond. Either a phase whose
 * style is `milestone` (a launch, a review, a decision), or any item written with one date.
 */
export function isEvent(doc: Doc, it: Item): boolean {
  return doc.phaseById.get(it.phase)?.style === 'milestone' || it.form === 'single';
}
const isMilestone = isEvent;

/** The phases a freeze stops: the ones it lists, else the plan's milestone phases (launches). */
export function freezeStops(doc: Doc, f: Freeze): string[] {
  return f.stops ?? doc.phases.filter((p) => p.style === 'milestone').map((p) => p.id);
}

/** Whether a piece of work clashes with a freeze: its kind is one the freeze stops, and it overlaps the freeze's days. */
export function clashesWith(doc: Doc, f: Freeze, it: Item): boolean {
  if (f.visionIds && !f.visionIds.includes(it.visionId)) return false;
  if (!freezeStops(doc, f).includes(it.phase)) return false;
  return isEvent(doc, it) ? it.start >= f.start && it.start <= f.end : it.start <= f.end && it.end >= f.start;
}

/** The freeze a piece of work clashes with, if any. */
export function freezeOf(doc: Doc, it: Item): Freeze | undefined {
  return doc.freezes.find((f) => clashesWith(doc, f, it));
}

/** Whether a freeze covers a goal's rows: one for everyone covers them all. */
export function freezeCovers(f: Freeze, visionId: string): boolean {
  return !f.visionIds || f.visionIds.includes(visionId);
}

export interface BlockedBy {
  /** The blocked initiative this waits on. */
  initiative: Initiative;
  /** True for the blocked initiative's own items; false for work further down the chain. */
  direct: boolean;
}

const blockedCache = new WeakMap<Doc, Map<string, BlockedBy>>();
/** Open items held up by a blocked initiative: its own, and everything that waits on them, all the way down. */
export function blockedItems(doc: Doc): Map<string, BlockedBy> {
  const cached = blockedCache.get(doc);
  if (cached) return cached;
  const out = new Map<string, BlockedBy>();
  const waiters = new Map<string, Item[]>();
  for (const it of doc.items) for (const a of it.after) waiters.set(a, [...(waiters.get(a) ?? []), it]);
  for (const ini of doc.initiatives) {
    if (!ini.blocked) continue;
    const queue = ini.items.filter((it) => !it.done);
    for (const it of queue) out.set(it.id, { initiative: ini, direct: true });
    while (queue.length) {
      const cur = queue.pop()!;
      for (const w of waiters.get(cur.id) ?? []) {
        if (w.done || out.has(w.id)) continue;
        out.set(w.id, { initiative: ini, direct: false });
        queue.push(w);
      }
    }
  }
  blockedCache.set(doc, out);
  return out;
}

export function computeIssues(doc: Doc, today: Day = docToday(doc)): Issue[] {
  // Messages name the year whenever it isn't this one ("ends Nov 12 2027"), so a date in the wrong year shows.
  const formatShort = (d: Day) => formatDay(d, today);
  const issues: Issue[] = [];
  const held = blockedItems(doc);
  const name = namer(doc);
  // Phases that run outside the timeframe written on their initiative's heading.
  for (const ini of doc.initiatives) {
    if (!ini.window) continue;
    const out = ini.items.filter((it) => !it.done && (it.start < ini.window!.start || it.end > ini.window!.end));
    if (!out.length) continue;
    const last = out.reduce((a, b) => (b.end > a.end ? b : a));
    issues.push({
      id: `window-${ini.id}`, severity: 'warning', kind: 'window', itemId: last.id, initiativeId: ini.id, line: ini.line,
      title: `${ini.title} runs outside its timeframe`,
      detail: `Planned for ${formatShort(ini.window.start)} – ${formatShort(ini.window.end)}; ${out.map((it) => `${itemTitle(doc, it)} (${isEvent(doc, it) ? formatShort(it.start) : `${formatShort(it.start)} – ${formatShort(it.end)}`})`).join(', ')} ${out.length === 1 ? 'falls' : 'fall'} outside it.`,
    });
  }

  for (const ini of doc.initiatives) {
    if (!ini.blocked) continue;
    const downstream = [...held.entries()].filter(([, b]) => b.initiative === ini && !b.direct).map(([id]) => doc.itemById.get(id)!);
    const first = ini.items.find((it) => !it.done) ?? ini.items[0];
    issues.push({
      id: `blocked-${ini.id}`, severity: 'error', kind: 'blocked', itemId: first?.id, initiativeId: ini.id, line: ini.line,
      title: `${ini.title} is blocked${ini.blocked.reason ? `: ${ini.blocked.reason}` : ''}`,
      detail: downstream.length
        ? `Held up with it: ${downstream.map((d) => itemTitle(doc, d)).join(', ')}.`
        : 'Nothing else waits on it.',
    });
  }
  for (const d of doc.diagnostics) {
    issues.push({
      id: `diag-${d.line}-${issues.length}`, severity: d.severity === 'error' ? 'error' : 'warning', kind: 'diagnostic',
      title: `Line ${d.line + 1}: ${d.message}`, detail: doc.lines[d.line]?.trim() ?? '', line: d.line,
    });
  }

  for (const it of doc.items) {
    if (it.done) continue;
    const late = isMilestone(doc, it) ? it.start < today : it.end < today;
    if (!late) continue;
    const deps = dependentsOf(doc, it.id).filter((d) => !d.done);
    const days = today - it.end;
    const title = name(it);
    // Every open item past its end is late (amber), whether or not anything waits on it; red is kept for blocked
    // work and broken commitments.
    issues.push({
      id: `overdue-${it.id}`, severity: 'warning', kind: 'overdue', itemId: it.id, initiativeId: it.initiativeId, line: it.line, days,
      title: `${title} is ${days} day${days === 1 ? '' : 's'} late`,
      detail: deps.length
        ? `Due ${formatShort(it.end)} and still open. ${deps.map((d) => itemTitle(doc, d)).join(', ')} depend${deps.length === 1 ? 's' : ''} on it.`
        : `Due ${formatShort(it.end)} and still open. Mark it done, or give it more time.`,
    });
  }

  const loops = dependencyLoops(doc);
  const inLoop = new Set(loops.flat().map((it) => it.id));
  for (const loop of loops) {
    const first = loop[0]!;
    const path = [...loop, first].map(name).join(' → ');
    issues.push({
      id: `cycle-${first.id}`, severity: 'error', kind: 'cycle', itemId: first.id, initiativeId: first.initiativeId, line: first.line,
      title: `Dependencies go round in a circle: ${path}`,
      detail: loop.length === 1
        ? `${name(first)} waits on itself. Take its own id out of its after list.`
        : 'Each one waits on the next, so none of them can start. Remove one of the after links to break the circle.',
    });
  }

  for (const t of doc.items) {
    if (t.done) continue;
    for (const ref of t.after) {
      const s = doc.itemById.get(ref);
      if (!s || (inLoop.has(s.id) && inLoop.has(t.id))) continue;
      const days = earliestAfter(doc, s, t) - t.start;
      if (days <= 0) {
        // On time if it takes as long as it likely will, but not if it takes as long as it can (6 to 8 weeks).
        const worst = s.latest !== undefined && !s.done ? earliestAfter(doc, s, t, s.start, s.latest) - t.start : 0;
        if (worst > 0) {
          issues.push({
            id: `dep-may-${s.id}-${t.id}`, severity: 'warning', kind: 'dependency', causeItemId: s.id, itemId: t.id, initiativeId: t.initiativeId, line: t.line, days: worst,
            title: `${name(t)} may ${isMilestone(doc, t) ? 'be' : 'start'} before ${name(s)} ${isMilestone(doc, s) ? '' : 'finishes'}`.trim(),
            detail: `${capital(startsText(doc, t))}. ${name(s)} usually takes ${usualLength(s)}, so it's likely done ${formatShort(s.end)} – ${formatShort(s.latest!)}: it holds if that's on the quick side.`,
          });
        }
        continue;
      }
      if (s.latest !== undefined && !s.done && !t.fixed && t.start > s.start) {
        // It usually takes a range of time but could be sooner: starting before the range is a risk, not a mistake.
        const by = isMilestone(doc, t) ? t.start : t.start - 1;
        issues.push({
          id: `dep-soon-${s.id}-${t.id}`, severity: 'warning', kind: 'dependency', atRisk: true, causeItemId: s.id, itemId: t.id, initiativeId: t.initiativeId, line: t.line, days,
          title: `${name(t)} needs ${name(s)} by ${formatShort(by)}, sooner than usual`,
          detail: `${name(s)} usually takes ${usualLength(s)}, so it's likely done ${formatShort(s.end)} – ${formatShort(s.latest)}. ${capital(startsText(doc, t))}, so it holds only if that's quicker than usual.`,
        });
        continue;
      }
      if (s.done) {
        // Done, but its dates still overlap: either it finished early and its dates are stale, or the plan is impossible.
        issues.push({
          id: `dep-${s.id}-${t.id}`, severity: 'warning', kind: 'dependency', causeItemId: s.id, itemId: t.id, initiativeId: t.initiativeId, line: t.line, days,
          title: `${name(s)} is marked done, but its dates overlap ${name(t)}`,
          detail: `${name(s)} ${endsText(doc, s)}, after ${name(t)} ${startsText(doc, t)}. If it finished early, change its dates to when it did.`,
        });
      } else if (!t.fixed) {
        // Agreed dates are reported once below, with the cause of the slip, however far up the chain it is.
        issues.push({
          id: `dep-${s.id}-${t.id}`, severity: 'error', kind: 'dependency', causeItemId: s.id, itemId: t.id, initiativeId: t.initiativeId, line: t.line, days,
          title: `${name(t)} ${isMilestone(doc, t) ? 'is' : 'starts'} before ${name(s)} ${isMilestone(doc, s) ? '' : 'finishes'}`.trim(),
          detail: `${capital(startsText(doc, t))}, but ${name(s)} ${endsText(doc, s)}.`,
        });
      }
    }
  }

  const { start: projected, driver } = projectStarts(doc, inLoop);
  for (const t of doc.items) {
    if (!t.fixed || t.done) continue;
    const earliest = projected.get(t.id) ?? t.start;
    if (earliest <= t.start) continue;
    // Walk back along what pushed it, to the item whose own dates cause the slip.
    const chain = [t];
    for (let cur = driver.get(t.id); cur && !chain.includes(cur); cur = driver.get(cur.id)) chain.unshift(cur);
    const cause = chain[0]!;
    issues.push({
      id: `risk-${t.id}`, severity: 'error', kind: 'dependency', agreed: true, causeItemId: cause.id, itemId: t.id, initiativeId: t.initiativeId, line: t.line,
      days: earliest - t.start,
      title: `Agreed date at risk: ${name(t)}`,
      detail: `Agreed for ${formatShort(t.start)}, but it can't happen before ${formatShort(earliest)}, because ${name(cause)} ${endsText(doc, cause)}`
        + `${chain.length > 2 ? ` (${chain.map(name).join(' → ')})` : ''}.`,
    });
  }

  for (const rule of doc.rules) {
    if (rule.kind !== 'buffer') continue;
    for (const it of doc.items) {
      if (it.phase !== rule.phase || it.done || (rule.team && !it.id.startsWith(`${rule.team}--`))) continue;
      const preds = predecessors(doc, it);
      if (preds.length === 0) continue;
      const last = Math.max(...preds.map((p) => p.end));
      // Days from the end of what comes before to this one: May 11 to May 25 is 14 days, two weeks.
      const gap = it.start - last;
      if (gap < rule.days) {
        const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
        issues.push({
          id: `buffer-${it.id}`, severity: 'warning', kind: 'buffer', itemId: it.id, initiativeId: it.initiativeId, line: it.line,
          days: rule.days - gap,
          title: `${name(it)} is too close to what comes before`,
          detail: `${gap <= 0 ? 'No' : `${gap} day${gap === 1 ? '' : 's'} of`} buffer${ini ? ` in ${ini.title}` : ''}; your rule asks for ${rule.days / 7 >= 1 && rule.days % 7 === 0 ? `${rule.days / 7} week${rule.days === 7 ? '' : 's'}` : `${rule.days} days`}.`,
        });
      }
    }
  }

  // Work a release freeze stops (launches, unless it says otherwise) that falls in it.
  for (const it of doc.items) {
    if (it.done) continue;
    const f = freezeOf(doc, it);
    if (!f) continue;
    const span = (a: Day, b: Day) => (a === b ? formatShort(a) : `${formatShort(a)} – ${formatShort(b)}`);
    const kinds = freezeStops(doc, f).map((id) => doc.phaseById.get(id)?.name ?? id);
    const list = kinds.length > 1 ? `${kinds.slice(0, -1).join(', ')} or ${kinds[kinds.length - 1]}` : kinds[0];
    const event = isEvent(doc, it);
    issues.push({
      id: `freeze-${it.id}`, severity: 'warning', kind: 'freeze', itemId: it.id, initiativeId: it.initiativeId, line: it.line,
      title: event ? `${name(it)} is during the ${f.name}` : `${name(it)} runs into the ${f.name}`,
      detail: `${event ? formatShort(it.start) : span(it.start, it.end)} ${event ? 'is inside' : 'overlaps'} the ${f.name} (${span(f.start, f.end)}), which stops ${list}. `
        + (event ? `Move it to ${formatShort(f.end + 1)} or later, or before ${formatShort(f.start)}.` : `Move it to start ${formatShort(f.end + 1)} or later, or to end before ${formatShort(f.start)}.`),
    });
  }

  for (const ini of doc.initiatives) {
    // Undecided, empty and finished initiatives need nothing more; `no ga` on the heading says this one never has one.
    if (ini.maybe || ini.items.length === 0 || ini.items.every((it) => it.done)) continue;
    for (const ph of doc.phases) {
      if (!ph.required || ini.skips?.includes(ph.id)) continue;
      if (!ini.items.some((it) => it.phase === ph.id)) {
        issues.push({
          id: `missing-${ini.id}-${ph.id}`, severity: 'note', kind: 'missing-phase', initiativeId: ini.id, line: ini.line,
          title: `${ini.title} has no ${ph.name}`,
          detail: `${ph.name} is a required phase in this process. If this initiative never has one, add "no ${ph.id}" to its heading.`,
        });
      }
    }
  }
  return sortIssues(issues.map((i) => snoozeIssue(doc, acceptIssue(doc, i))));
}

/** Problems that are about an item, put aside on its line; the rest of the kinds that can be snoozed are the initiative's. */
const ITEM_SNOOZE: ReadonlySet<Issue['kind']> = new Set(['overdue', 'stale', 'dependency', 'buffer', 'freeze']);
const INITIATIVE_SNOOZE: ReadonlySet<Issue['kind']> = new Set(['blocked', 'window']);

/** Whether a problem can be put aside: broken lines and loops can't, they have to be fixed. */
export function canSnooze(issue: Issue): boolean {
  return ITEM_SNOOZE.has(issue.kind) || INITIATIVE_SNOOZE.has(issue.kind);
}

/** The line a problem's snooze is written on: its item's, or its initiative's heading. */
export function snoozeTarget(issue: Issue): { itemId: string } | { initiativeId: string } | null {
  if (ITEM_SNOOZE.has(issue.kind) && issue.itemId) return { itemId: issue.itemId };
  if (INITIATIVE_SNOOZE.has(issue.kind) && issue.initiativeId) return { initiativeId: issue.initiativeId };
  return null;
}

/**
 * A problem on an item or initiative marked `snoozed until <day> "why"` is quiet until that day: listed, greyed out
 * with the reason, and not counted. From that day it counts again, and says it was snoozed so the why isn't lost.
 */
function snoozeIssue(doc: Doc, issue: Issue): Issue {
  if (issue.severity === 'accepted' || issue.severity === 'note') return issue;
  const target = snoozeTarget(issue);
  const z = !target ? undefined
    : 'itemId' in target ? doc.itemById.get(target.itemId)?.snoozed
    : doc.initiatives.find((i) => i.id === target.initiativeId)?.snoozed;
  if (!z) return issue;
  const today = docToday(doc);
  const day = formatDay(z.until, today);
  if (today >= z.until) return { ...issue, detail: `${issue.detail} Snoozed until ${day}: ${z.reason}` };
  return { ...issue, severity: 'snoozed', snoozed: z, detail: `${issue.detail} Snoozed until ${day}: ${z.reason}` };
}

/** Buffer, dependency and freeze warnings on an item marked `accepted "reason"` stay listed, greyed, but stop counting. */
function acceptIssue(doc: Doc, issue: Issue): Issue {
  const it = issue.itemId ? doc.itemById.get(issue.itemId) : undefined;
  if (!it?.accepted || (issue.kind !== 'buffer' && issue.kind !== 'dependency' && issue.kind !== 'freeze')) return issue;
  return { ...issue, severity: 'accepted', accepted: it.accepted, detail: `${issue.detail} Accepted: ${it.accepted}` };
}

const RANK: Record<Severity, number> = { error: 1, warning: 2, info: 3, note: 4, snoozed: 5, accepted: 6 };

/**
 * Most serious first, the same everywhere issues are listed: agreed dates at risk, then errors, then warnings, then
 * open items and notes, then snoozed ones, then accepted ones. Within each, the most days late first; ties keep the order they were found in.
 */
export function sortIssues(issues: Issue[]): Issue[] {
  const rank = (i: Issue) => (i.agreed && i.severity === 'error' ? 0 : RANK[i.severity]);
  return [...issues].sort((a, b) => rank(a) - rank(b) || (b.days ?? -1) - (a.days ?? -1));
}

/** The first day `t` can be, given what `s` is planned to do: the same day after a milestone, the day after a bar. */
export function earliestAfter(doc: Doc, s: Item, t: Item, sStart = s.start, sEnd = s.end): Day {
  if (isMilestone(doc, s)) return sStart;
  // A milestone can be on the day the bar before it ends (a gate the day a build finishes); a bar starts the day after.
  return isMilestone(doc, t) ? sEnd : sEnd + 1;
}

/**
 * The earliest start of every open item, following `after` links all the way up the chain from planned dates, and,
 * for each item that something pushes later, the item that pushes it. Done items push nothing; loops are left out.
 */
function projectStarts(doc: Doc, inLoop: Set<string>): { start: Map<string, Day>; driver: Map<string, Item> } {
  const start = new Map<string, Day>();
  const driver = new Map<string, Item>();
  const visit = (it: Item): Day => {
    const known = start.get(it.id);
    if (known !== undefined) return known;
    let best = it.start;
    start.set(it.id, best);
    if (!it.done && !inLoop.has(it.id)) {
      for (const ref of it.after) {
        const s = doc.itemById.get(ref);
        if (!s || s.done || inLoop.has(s.id)) continue;
        const sStart = visit(s);
        const at = earliestAfter(doc, s, it, sStart, s.end + (sStart - s.start));
        if (at > best) { best = at; driver.set(it.id, s); }
      }
    }
    start.set(it.id, best);
    return best;
  };
  for (const it of doc.items) visit(it);
  return { start, driver };
}

/** Each circle of `after` links within the plan, as the items in order (a waits on b, which waits on a…). */
export function dependencyLoops(doc: Doc): Item[][] {
  const preds = (it: Item) => it.after.map((id) => doc.itemById.get(id)).filter((x): x is Item => !!x);
  const state = new Map<string, 'open' | 'done'>();
  const stack: Item[] = [];
  const loops: Item[][] = [];
  const seen = new Set<string>();
  const visit = (it: Item) => {
    state.set(it.id, 'open');
    stack.push(it);
    for (const p of preds(it)) {
      if (state.get(p.id) === 'open') {
        // Back to something still on the path: the path from there is a circle. Read it in "waits on" order.
        const loop = stack.slice(stack.indexOf(p));
        const key = loop.map((x) => x.id).sort().join(' ');
        if (!seen.has(key)) { seen.add(key); loops.push(loop); }
      } else if (!state.has(p.id)) visit(p);
    }
    stack.pop();
    state.set(it.id, 'done');
  };
  for (const it of doc.items) if (!state.has(it.id)) visit(it);
  return loops;
}

/**
 * Names items in problem messages. An item's title is usually enough, but unlabelled phases of one initiative share
 * it ("Cards Checkpoint" three times), so those get their dates too, and their id if the dates match as well.
 */
function namer(doc: Doc): (it: Item) => string {
  const count = new Map<string, number>();
  const bump = (k: string) => count.set(k, (count.get(k) ?? 0) + 1);
  const when = (it: Item) => (isEvent(doc, it) ? formatShort(it.start) : `${formatShort(it.start)} – ${formatShort(it.end)}`);
  for (const it of doc.items) { bump(itemTitle(doc, it)); bump(`${itemTitle(doc, it)} (${when(it)})`); }
  return (it) => {
    const title = itemTitle(doc, it);
    if ((count.get(title) ?? 0) < 2) return title;
    const dated = `${title} (${when(it)})`;
    return (count.get(dated) ?? 0) < 2 || !it.explicitId ? dated : `${title} (${when(it)}, ${it.id})`;
  };
}

/** "starts Mar 3" for a bar, "is on Mar 3" for a milestone. */
function startsText(doc: Doc, it: Item): string {
  const day = (d: Day) => formatDay(d, docToday(doc));
  return isMilestone(doc, it) ? `is on ${day(it.start)}` : `starts ${day(it.start)}`;
}

/** "ends Mar 3" for a bar, "is on Mar 3" for a milestone. */
function endsText(doc: Doc, it: Item): string {
  const day = (d: Day) => formatDay(d, docToday(doc));
  return isMilestone(doc, it) ? `is on ${day(it.start)}` : `ends ${day(it.end)}`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Explicit `after` items, or else the previous item in the same initiative. */
export function predecessors(doc: Doc, it: Item): Item[] {
  const explicit = it.after.map((id) => doc.itemById.get(id)).filter((x): x is Item => !!x);
  if (explicit.length) return explicit;
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
  const before = (ini?.items ?? []).filter((o) => o !== it && o.end < it.start && !isMilestone(doc, o));
  if (!before.length) return [];
  return [before.reduce((a, b) => (b.end > a.end ? b : a))];
}

export type Tone = 'risk' | 'watch' | 'ok' | 'done' | 'maybe';

export interface Status {
  tone: Tone;
  text: string;
}

/** A one-line status for a set of items (an initiative or a vision). */
export function statusOf(doc: Doc, items: Item[], issues: Issue[], today: Day = docToday(doc)): Status {
  const formatShort = (d: Day) => formatDay(d, today);
  const ids = new Set(items.map((i) => i.id));
  const held = blockedItems(doc);
  const own = items.map((i) => held.get(i.id)).find((b) => b?.direct);
  if (own) return { tone: 'risk', text: `Blocked${own.initiative.blocked!.reason ? `: ${own.initiative.blocked!.reason}` : ''}` };
  const upstream = items.map((i) => held.get(i.id)).find(Boolean);
  if (upstream) return { tone: 'risk', text: `Waiting on ${upstream.initiative.title}, which is blocked` };
  const mine = issues.filter((x) => x.itemId && ids.has(x.itemId));
  if (mine.some((x) => x.severity === 'error')) return { tone: 'risk', text: mine.find((x) => x.severity === 'error')!.title };
  if (mine.some((x) => x.severity === 'warning')) return { tone: 'watch', text: mine.find((x) => x.severity === 'warning')!.title };
  const active = items.filter((it) => !it.done && it.start <= today && today <= it.end);
  const waiting = active.find((a) => doc.phaseById.get(a.phase)?.anywhere);
  if (waiting) return { tone: 'watch', text: `Waiting on ${waiting.by ?? 'someone else'}` };
  if (active.length) return { tone: 'ok', text: `In progress: ${doc.phaseById.get(active[0]!.phase)?.name ?? active[0]!.phase}` };
  const next = items.filter((it) => it.start > today).sort((a, b) => a.start - b.start)[0];
  if (next) return { tone: 'ok', text: `Next: ${doc.phaseById.get(next.phase)?.name ?? next.phase} on ${formatShort(next.start)}` };
  if (items.length === 0) return { tone: 'maybe', text: 'Nothing scheduled' };
  return { tone: 'done', text: 'Done' };
}

export function initiativeStatus(doc: Doc, ini: Initiative, issues: Issue[], today?: Day): Status {
  const formatShort = (d: Day) => formatDay(d, today ?? docToday(doc));
  if (ini.maybe) return { tone: 'maybe', text: ini.maybe.text ? `Undecided · maybe ${ini.maybe.text}` : 'Undecided' };
  if (ini.window && ini.items.length === 0) return { tone: 'ok', text: `Planned for ${formatShort(ini.window.start)} – ${formatShort(ini.window.end)}, no phases yet` };
  return statusOf(doc, ini.items, issues, today);
}

/** Issues that count toward "N issues" (notes are informational only, accepted warnings have been dealt with, snoozed ones wait). */
export function countable(issues: Issue[]): Issue[] {
  return issues.filter((i) => i.severity !== 'note' && i.severity !== 'accepted' && i.severity !== 'snoozed');
}

/** "6 to 8 weeks": how long something that takes a range of time usually takes, from its start. */
export function usualLength(it: Item): string {
  const a = it.end - it.start + 1, b = (it.latest ?? it.end) - it.start + 1;
  const wk = a % 7 === 0 && b % 7 === 0;
  return wk ? `${a / 7} to ${b / 7} weeks` : `${a} to ${b} days`;
}
