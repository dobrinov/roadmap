import { type Day, MONTHS, ymd } from './dates';
import { describeDateChange } from './changes';
import { type Issue, initiativeStatus, isEvent, itemTitle } from './checks';
import { type NoteKind, type NoteSource, type SentUpdate, type UpdateStatus, STATUS_NAMES, isConcern, readNotes, readSent, sentWeekOf } from './worklog';
import type { Doc } from './types';

/**
 * The weekly update: what was logged in a week (work, problems, events, decisions, date moves and milestones
 * reached), and a draft built from it that the person picks from, edits and groups before sending it on.
 */

export type EntryKind = NoteKind | 'moved' | 'reached';

/** Something that happened in the week, from the work log, the log of date changes or a milestone marked done. */
export interface WeekEntry {
  /** Stable while the plan's lines stay the same kind of thing: the draft refers to entries by it. */
  key: string;
  kind: EntryKind;
  on: Day;
  /** The initiative it is about, when it is still in the plan. */
  initiativeId?: string;
  /** The initiative's name (as it is now, or as logged when it's gone). */
  initiativeName?: string;
  /** Not on the roadmap, or a whole goal (then its name, and `goalId`). */
  topic?: string;
  /** The goal it is about, when it is about a whole goal rather than one initiative. */
  goalId?: string;
  by?: string;
  /** What was logged; for a date move, why it moved. */
  text: string;
  need?: string;
  /** For a problem or risk: what we are doing about it. */
  doing?: string;
  resolved?: boolean;
  context?: string;
  sources?: NoteSource[];
  /** A date move or a milestone reached. */
  move?: { what: string; from: string; to: string; shift: string; tone: 'later' | 'earlier' | 'same' | 'reached' };
  /** The `note` line, for notes. */
  noteLine?: number;
}

export type Grouping = 'initiative' | 'kind' | 'timeline' | 'custom';

export interface UpdateItem {
  /** The entry it came from (`WeekEntry.key`); a line someone added by hand has a key starting `own:`. */
  key: string;
  text: string;
}

export interface UpdateSection {
  id: string;
  title: string;
  /** An initiative's section shows its status. */
  initiativeId?: string;
  items: UpdateItem[];
}

export interface UpdateDraft {
  /** The Monday of the week. */
  week: Day;
  headline: string;
  summary: string;
  sections: UpdateSection[];
  /** Decisions and help needed. */
  asks: UpdateItem[];
  /** Each initiative's status (by id). */
  statuses: Record<string, UpdateStatus>;
  grouping: Grouping;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The Monday of the week a day is in. */
export function weekOf(day: Day): Day {
  return day - ((ymd(day).weekday + 6) % 7);
}

/** "30 Nov – 4 Dec 2026": the working week. */
export function weekLabel(week: Day): string {
  const a = ymd(week);
  const b = ymd(week + 4);
  const left = a.year !== b.year ? `${a.date} ${MONTHS[a.month0]} ${a.year}` : a.month0 !== b.month0 ? `${a.date} ${MONTHS[a.month0]}` : `${a.date}`;
  return `${left} – ${b.date} ${MONTHS[b.month0]} ${b.year}`;
}

/** "Wed 2 Dec". */
export function dayLabel(day: Day): string {
  const d = ymd(day);
  return `${DAY_NAMES[d.weekday]} ${d.date} ${MONTHS[d.month0]}`;
}

const short = (day: Day) => { const d = ymd(day); return `${d.date} ${MONTHS[d.month0]}`; };

/** Everything logged from Monday to Sunday of a week (or to `end`), newest first. */
export function weekEntries(doc: Doc, week: Day, end: Day = week + 6): WeekEntry[] {
  const inWeek = (d: Day) => d >= week && d <= end;
  const iniName = (id?: string) => (id ? doc.initiatives.find((i) => i.id === id)?.title : undefined);
  const out: WeekEntry[] = [];
  for (const n of readNotes(doc)) {
    if (!inWeek(n.on)) continue;
    const there = n.about ? doc.initiatives.some((i) => i.id === n.about) : false;
    out.push({
      key: `note:${n.on}:${n.kind}:${n.text.slice(0, 48)}`, kind: n.kind, on: n.on,
      initiativeId: there ? n.about : undefined, initiativeName: iniName(n.about) ?? n.aboutName,
      topic: n.about ? undefined : n.goal ? (doc.visions.find((v) => v.id === n.goal)?.title ?? n.aboutName ?? n.goal) : n.topic,
      ...(n.goal && !n.about ? { goalId: n.goal } : {}), by: n.by, text: n.text, need: n.need, doing: n.doing, resolved: n.resolved, context: n.context, sources: n.sources, noteLine: n.line,
    });
  }
  for (const c of doc.dateChanges) {
    if (!inWeek(c.on)) continue;
    const v = describeDateChange(doc, c);
    const it = doc.itemById.get(c.id);
    const iniId = it?.initiativeId ?? (c.about && doc.initiatives.some((i) => i.id === c.about) ? c.about : undefined);
    out.push({
      key: `moved:${c.on}:${c.id}:${c.line}`, kind: 'moved', on: c.on, by: c.by,
      initiativeId: iniId, initiativeName: iniName(iniId),
      text: c.reason ?? '', move: { what: v.title, from: v.from, to: v.to, shift: v.shift, tone: v.tone }, noteLine: c.line,
    });
  }
  // A milestone marked done whose date falls in the week.
  for (const it of doc.items) {
    if (!it.done || !isEvent(doc, it) || !inWeek(it.start)) continue;
    out.push({
      key: `reached:${it.id}`, kind: 'reached', on: it.start, initiativeId: it.initiativeId, initiativeName: iniName(it.initiativeId),
      text: '', move: { what: itemTitle(doc, it), from: '', to: short(it.start), shift: it.fixed ? 'on the fixed date' : 'reached', tone: 'reached' },
    });
  }
  // Newest first; on the same day, what was logged last (lower in the file) first.
  return out.sort((a, b) => b.on - a.on || (b.noteLine ?? -1) - (a.noteLine ?? -1));
}

/** The text an entry starts with in the update. */
export function entryText(e: WeekEntry): string {
  return e.text;
}

/** A line of the update as text: a date move reads as "Build ends: 8 Jan → 22 Jan (2 weeks later) — why". */
export function itemLine(item: UpdateItem, e: WeekEntry | undefined): string {
  if (!e?.move) return item.text;
  const m = e.move;
  const head = m.tone === 'reached' ? `${m.what}: reached ${m.to}${m.shift === 'reached' ? '' : `, ${m.shift}`}` : `${m.what}: ${m.from} → ${m.to} (${m.shift.toLowerCase()})`;
  return item.text.trim() ? `${head} — ${item.text.trim()}` : head;
}

const KIND_GROUPS: Array<{ id: string; title: string; kinds: EntryKind[] }> = [
  { id: 'k-timeline', title: 'Timeline and milestones', kinds: ['moved', 'reached'] },
  { id: 'k-delivered', title: 'Delivered this week', kinds: ['delivered'] },
  { id: 'k-problem', title: 'Problems and risks', kinds: ['problem', 'risk'] },
  { id: 'k-decided', title: 'Decisions', kinds: ['decided'] },
  { id: 'k-happened', title: 'Also worth knowing', kinds: ['happened'] },
];

export const OTHER_SECTION = 'Also this week (not on the roadmap)';

const isTimeline = (e?: WeekEntry) => e?.kind === 'moved' || e?.kind === 'reached';

/**
 * Sorts the update's items into sections: by initiative (date moves first in each, then the rest, and what isn't on
 * the roadmap at the end), by kind, or with every date move in one "Timeline changes" section on top and the rest by
 * initiative. Lines added by hand, and entries no longer in the week, go with the section they were in, else last.
 */
export function groupItems(doc: Doc, items: UpdateItem[], entries: WeekEntry[], by: Exclude<Grouping, 'custom'>, was: UpdateSection[] = []): UpdateSection[] {
  const byKey = new Map(entries.map((e) => [e.key, e] as const));
  const out: UpdateSection[] = [];
  const loose: UpdateItem[] = [];
  const known = items.filter((i) => { if (byKey.has(i.key)) return true; loose.push(i); return false; });
  if (by === 'kind') {
    for (const g of KIND_GROUPS) {
      const its = known.filter((i) => g.kinds.includes(byKey.get(i.key)!.kind));
      if (its.length) out.push({ id: g.id, title: g.title, items: its });
    }
  } else {
    let rest = known;
    if (by === 'timeline') {
      const tl = known.filter((i) => isTimeline(byKey.get(i.key)));
      if (tl.length) out.push({ id: 't-timeline', title: 'Timeline changes', items: tl });
      rest = known.filter((i) => !isTimeline(byKey.get(i.key)));
    }
    for (const ini of doc.initiatives) {
      const mine = rest.filter((i) => byKey.get(i.key)!.initiativeId === ini.id);
      if (!mine.length) continue;
      const ordered = [...mine.filter((i) => isTimeline(byKey.get(i.key))), ...mine.filter((i) => !isTimeline(byKey.get(i.key)))];
      out.push({ id: `i-${ini.id}`, title: ini.title, initiativeId: ini.id, items: ordered });
    }
    const other = rest.filter((i) => !byKey.get(i.key)!.initiativeId);
    if (other.length) out.push({ id: 'other', title: OTHER_SECTION, items: other });
  }
  for (const it of loose) {
    const home = was.find((s) => s.items.some((x) => x.key === it.key));
    const target = (home && out.find((s) => s.id === home.id)) ?? out[out.length - 1];
    if (target) target.items.push(it);
    else out.push({ id: home?.id ?? 'other', title: home?.title ?? OTHER_SECTION, initiativeId: home?.initiativeId, items: [it] });
  }
  return out;
}

/** The update sent most recently before a week. */
export function lastSentBefore(doc: Doc, week: Day): SentUpdate | undefined {
  return readSent(doc).filter((s) => sentWeekOf(s) < week).sort((a, b) => sentWeekOf(b) - sentWeekOf(a) || b.on - a.on)[0];
}

/** An initiative's status, and in a few words why. */
export interface Assessment {
  status: UpdateStatus;
  reason: string;
}

/**
 * A first guess at an initiative's status, for the person to confirm, with the reason: done when all its work is
 * done; at risk when plan health says so, with an open problem that needs help, or a slip of three weeks or more;
 * watch with any open problem or risk, a slip, or a plan-health warning; otherwise what it was last time, or on track.
 */
export function assessInitiative(doc: Doc, initiativeId: string, entries: WeekEntry[], week: Day, issues: Issue[] = [], end: Day = week + 6): Assessment {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (ini && ini.items.length && ini.items.every((i) => i.done)) return { status: 'done', reason: 'all its work is done' };
  // What plan health says about it (blocked, late, a clash) counts as much as what was logged.
  const health = ini && issues.length ? initiativeStatus(doc, ini, issues) : undefined;
  if (health?.tone === 'risk') return { status: 'at-risk', reason: lower(health.text) };
  // Work that needs something sooner than it usually takes (6 to 8 weeks): at risk, though not wrong.
  const soon = ini ? issues.find((i) => i.atRisk && i.initiativeId === ini.id && i.severity === 'warning') : undefined;
  if (soon) return { status: 'at-risk', reason: lower(soon.title) };
  const mine = entries.filter((e) => e.initiativeId === initiativeId);
  // Problems and risks stay open until marked resolved, whenever they were logged.
  const open = readNotes(doc).filter((n) => isConcern(n.kind) && !n.resolved && n.about === initiativeId);
  const slips = mine.filter((e) => e.kind === 'moved' && e.move?.tone === 'later');
  const big = doc.dateChanges.find((c) => c.on >= week && c.on <= end && doc.itemById.get(c.id)?.initiativeId === initiativeId && c.to.end - c.from.end >= 21);
  const needy = open.find((n) => n.kind === 'problem' && n.need);
  if (needy) return { status: 'at-risk', reason: `a problem needs help: ${bare(needy.text)}` };
  if (big) return { status: 'at-risk', reason: `a date moved ${Math.round((big.to.end - big.from.end) / 7)} weeks later` };
  const problem = open.find((n) => n.kind === 'problem');
  if (problem) return { status: 'watch', reason: `an open problem: ${bare(problem.text)}` };
  const risk = open.find((n) => n.kind === 'risk');
  if (risk) return { status: 'watch', reason: `a risk: ${bare(risk.text)}` };
  if (slips.length) return { status: 'watch', reason: `${slips.length === 1 ? 'a date' : `${slips.length} dates`} moved later this week` };
  if (health?.tone === 'watch') return { status: 'watch', reason: lower(health.text) };
  const was = lastSentBefore(doc, week)?.statuses[initiativeId];
  return was ? { status: was, reason: `no change since the last update (${STATUS_NAMES[was].toLowerCase()})` } : { status: 'on-track', reason: 'no open problems or risks' };
}

/** Its first sentence, without the full stop, to sit inside another sentence. */
export const bare = (s: string) => (s.trim().split(/(?<=[.!?])\s+/)[0] ?? '').replace(/[.\s]+$/, '');
/** A status line from plan health ("Blocked: …") inside a sentence. */
const lower = (s: string) => bare(s && /^[A-Z][a-z]/.test(s) && !/^[A-Z][a-z]+ [A-Z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

/** The status alone: see `assessInitiative`. */
export function suggestStatus(doc: Doc, initiativeId: string, entries: WeekEntry[], week: Day, issues: Issue[] = []): UpdateStatus {
  return assessInitiative(doc, initiativeId, entries, week, issues).status;
}

/**
 * The first draft of a week's update: every entry in, grouped by initiative, each initiative's status suggested, and
 * the open problems that need something listed as decisions and help needed. The headline and summary are left for
 * the person (or Claude) to write.
 */
export function draftUpdate(doc: Doc, week: Day, entries = weekEntries(doc, week), issues: Issue[] = []): UpdateDraft {
  const items = [...entries].reverse().map((e) => ({ key: e.key, text: entryText(e) }));
  const sections = groupItems(doc, items, entries, 'initiative');
  const statuses: Record<string, UpdateStatus> = {};
  for (const s of sections) if (s.initiativeId) statuses[s.initiativeId] = suggestStatus(doc, s.initiativeId, entries, week, issues);
  const asks = readNotes(doc)
    .filter((n) => isConcern(n.kind) && !n.resolved && n.need)
    .map((n) => {
      const e = entries.find((x) => x.noteLine === n.line);
      const name = (n.about && doc.initiatives.find((i) => i.id === n.about)?.title)
        ?? (n.goal && doc.visions.find((v) => v.id === n.goal)?.title) ?? n.aboutName ?? n.topic;
      return { key: e?.key ?? `own:ask:${n.line}`, text: name ? `${name}: ${n.need}` : n.need! };
    });
  return { week, headline: '', summary: '', sections, asks, statuses, grouping: 'initiative' };
}

/** The keys of the entries the draft uses. */
export function usedKeys(draft: UpdateDraft): Set<string> {
  return new Set(draft.sections.flatMap((s) => s.items.map((i) => i.key)));
}

/** The update as text to paste into Slack, Teams or an email: `*bold*` headings, `•` bullets. */
export function updateText(doc: Doc, draft: UpdateDraft, entries: WeekEntry[], opts: { link?: string } = {}): string {
  const byKey = new Map(entries.map((e) => [e.key, e] as const));
  const was = lastSentBefore(doc, draft.week)?.statuses ?? {};
  const out: string[] = [`*${doc.title ?? 'Plan'} · Weekly update · ${weekLabel(draft.week)}*`];
  if (draft.headline.trim()) out.push('', `*${draft.headline.trim()}*`);
  if (draft.summary.trim()) out.push(draft.headline.trim() ? draft.summary.trim() : `\n${draft.summary.trim()}`);
  for (const s of draft.sections) {
    if (!s.items.length && !s.initiativeId) continue;
    const st = s.initiativeId ? draft.statuses[s.initiativeId] : undefined;
    const prev = s.initiativeId ? was[s.initiativeId] : undefined;
    const status = st ? ` — ${STATUS_NAMES[st].toUpperCase()}${prev && prev !== st ? ` (was ${STATUS_NAMES[prev]})` : ''}` : '';
    out.push('', `*${s.title.trim() || 'Untitled'}*${status}`);
    for (const it of s.items) {
      const line = itemLine(it, byKey.get(it.key)).trim();
      if (line) out.push(`• ${line}`);
    }
  }
  const asks = draft.asks.map((a) => a.text.trim()).filter(Boolean);
  if (asks.length) out.push('', '*Decisions and help needed*', ...asks.map((a) => `• ${a}`));
  if (opts.link) out.push('', opts.link);
  return out.join('\n');
}

/** An entry of the log as it is shown: one note, or the date changes that were logged together. */
export interface LogItem {
  entry: WeekEntry;
  /** The date changes in it (several when they were logged together); empty for a note. */
  moves: WeekEntry[];
  /** Why they moved, said once for all of them: the reason most of them share. A move with another reason keeps its own. */
  reason: string;
}

/**
 * Date changes logged together are one entry: the same day, the same person (or nobody), and written next to each
 * other in the file. Works on `weekEntries` order (newest first; on a day, lowest in the file first).
 */
export function groupDateMoves(entries: WeekEntry[]): LogItem[] {
  const out: LogItem[] = [];
  for (const e of entries) {
    const last = out[out.length - 1];
    const prev = last?.moves[last.moves.length - 1];
    if (e.kind === 'moved' && prev && prev.on === e.on && prev.by === e.by && e.noteLine !== undefined && prev.noteLine !== undefined && Math.abs(prev.noteLine - e.noteLine) === 1) {
      last!.moves.push(e);
      continue;
    }
    out.push({ entry: e, moves: e.kind === 'moved' ? [e] : [], reason: e.text });
  }
  for (const g of out) {
    if (g.moves.length < 2) continue;
    // Shown oldest line first, the order they were logged in.
    g.moves.sort((a, b) => (a.noteLine ?? 0) - (b.noteLine ?? 0));
    const count = new Map<string, number>();
    for (const m of g.moves) if (m.text) count.set(m.text, (count.get(m.text) ?? 0) + 1);
    g.reason = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    g.entry = g.moves[0]!;
  }
  return out;
}
