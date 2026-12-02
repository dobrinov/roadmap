import { type Day, MONTHS, ymd } from './dates';
import { describeDateChange } from './changes';
import { type Issue, initiativeStatus, isEvent, itemTitle } from './checks';
import { type NoteKind, type SentUpdate, type UpdateStatus, STATUS_NAMES, readNotes, readSent } from './worklog';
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
  resolved?: boolean;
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

/** Everything logged from Monday to Sunday of a week, newest first. */
export function weekEntries(doc: Doc, week: Day): WeekEntry[] {
  const inWeek = (d: Day) => d >= week && d <= week + 6;
  const iniName = (id?: string) => (id ? doc.initiatives.find((i) => i.id === id)?.title : undefined);
  const out: WeekEntry[] = [];
  for (const n of readNotes(doc)) {
    if (!inWeek(n.on)) continue;
    const there = n.about ? doc.initiatives.some((i) => i.id === n.about) : false;
    out.push({
      key: `note:${n.on}:${n.kind}:${n.text.slice(0, 48)}`, kind: n.kind, on: n.on,
      initiativeId: there ? n.about : undefined, initiativeName: iniName(n.about) ?? n.aboutName,
      topic: n.about ? undefined : n.goal ? (doc.visions.find((v) => v.id === n.goal)?.title ?? n.aboutName ?? n.goal) : n.topic,
      ...(n.goal && !n.about ? { goalId: n.goal } : {}), by: n.by, text: n.text, need: n.need, resolved: n.resolved, noteLine: n.line,
    });
  }
  for (const c of doc.dateChanges) {
    if (!inWeek(c.on)) continue;
    const v = describeDateChange(doc, c);
    const it = doc.itemById.get(c.id);
    out.push({
      key: `moved:${c.on}:${c.id}`, kind: 'moved', on: c.on,
      initiativeId: it?.initiativeId, initiativeName: iniName(it?.initiativeId),
      text: c.reason ?? '', move: { what: v.title, from: v.from, to: v.to, shift: v.shift, tone: v.tone },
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
  { id: 'k-problem', title: 'Problems', kinds: ['problem'] },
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
  return readSent(doc).filter((s) => s.on < week).sort((a, b) => b.on - a.on)[0];
}

/**
 * A first guess at an initiative's status, for the person to confirm: done when all its work is done; at risk with an
 * open problem that needs help or a slip of three weeks or more; watch with any open problem or slip; otherwise what
 * it was last time, or on track.
 */
export function suggestStatus(doc: Doc, initiativeId: string, entries: WeekEntry[], week: Day, issues: Issue[] = []): UpdateStatus {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (ini && ini.items.length && ini.items.every((i) => i.done)) return 'done';
  // What plan health says about it (blocked, late, a clash) counts as much as what was logged.
  const health = ini && issues.length ? initiativeStatus(doc, ini, issues).tone : undefined;
  if (health === 'risk') return 'at-risk';
  const mine = entries.filter((e) => e.initiativeId === initiativeId);
  // Problems stay open until marked resolved, whenever they were logged.
  const open = readNotes(doc).filter((n) => n.kind === 'problem' && !n.resolved && n.about === initiativeId);
  const slips = mine.filter((e) => e.kind === 'moved' && e.move?.tone === 'later');
  const bigSlip = doc.dateChanges.some((c) => c.on >= week && c.on <= week + 6 && doc.itemById.get(c.id)?.initiativeId === initiativeId && c.to.end - c.from.end >= 21);
  if (open.some((n) => n.need) || bigSlip) return 'at-risk';
  if (open.length || slips.length || health === 'watch') return 'watch';
  return lastSentBefore(doc, week)?.statuses[initiativeId] ?? 'on-track';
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
    .filter((n) => n.kind === 'problem' && !n.resolved && n.need)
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
