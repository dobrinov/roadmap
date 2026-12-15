import { type Day, MONTHS, ymd } from './dates';
import { docToday, parse } from './parse';
import { replaceLines } from './edit';
import { ensureExplicitId, goalFinished } from './authoring';
import { isEvent, itemTitle } from './checks';
import type { DateChange, DateSpan, Doc, Item } from './types';
import { LOG_HEADER, appendToLog } from './worklog';

/**
 * Date changes in the work log.
 *
 * When a phase's dates change, the app asks whether to log it. Each logged change is a `note moved` line in the work
 * log, with the other notes: the day it was logged, who logged it, the initiative, the phase and its name then, from
 * when, to when and, optionally, why it moved (which can be added later). Delete a line to take it out of the log.
 *
 * Plans from before kept them as `moved` lines under their own header; logging a change moves those into the work log.
 */

const HEADER = '// Log of date changes. Delete a line to take it out.';
const OLD_HEADER = '// Date changes to share.';

/** A full date, year and all, so logged changes never depend on the plan's range. */
function fullDate(day: Day): string {
  const { year, month0, date } = ymd(day);
  return `${MONTHS[month0]} ${date} ${year}`;
}

/** Dates as the phase line had them, `~` soft end and `?` tentative included, so the log says what was promised. */
function span(r: DateSpan): string {
  const q = r.tentative ? '?' : '';
  return r.start === r.end ? `${fullDate(r.start)}${q}` : `${fullDate(r.start)} .. ${r.softEnd ? '~' : ''}${fullDate(r.end)}${q}`;
}

/** Text inside `"…"` can't hold a straight quote or a line break. */
const quotable = (s: string) => s.replace(/"/g, '\'').replace(/\s+/g, ' ').trim();

/** A date change as a line of the work log. */
export function dateChangeLine(c: Pick<DateChange, 'id' | 'from' | 'to' | 'on' | 'reason' | 'rescope' | 'name' | 'by' | 'about'> & { aboutName?: string }): string {
  return [
    `note moved  on ${fullDate(c.on)}`,
    c.by ? `by ${c.by}` : '',
    c.about ? `about ${c.about}${c.aboutName ? ` as "${quotable(c.aboutName)}"` : ''}` : '',
    `phase ${c.id}${c.name ? ` named "${quotable(c.name)}"` : ''}`,
    `from ${span(c.from)}`,
    `to ${span(c.to)}`,
    c.rescope ? 'rescope' : '',
    c.reason && quotable(c.reason) ? `"${quotable(c.reason)}"` : '',
  ].filter(Boolean).join('  ');
}

/** A change's line written again, with what the doc knows of its initiative. */
function lineFor(doc: Doc, c: Omit<DateChange, 'line'>): string {
  const ini = c.about ? doc.initiatives.find((i) => i.id === c.about) : undefined;
  const about = ini?.id ?? doc.itemById.get(c.id)?.initiativeId;
  const aboutName = about ? doc.initiatives.find((i) => i.id === about)?.title : undefined;
  return dateChangeLine({ ...c, ...(about ? { about } : {}), ...(aboutName ? { aboutName } : {}) });
}

/**
 * Moves old `moved` lines into the work log as `note moved` lines, where they are, and takes out their header (or
 * makes it the work log's, when there's no work log yet). Returns the text unchanged when there are none.
 */
export function migrateDateLog(text: string): string {
  const doc = parse(text);
  const old = doc.dateChanges.filter((c) => c.legacy);
  if (!old.length) return text;
  const edits = new Map<number, string | null>(old.map((c) => [c.line, lineFor(doc, c)]));
  const hasLog = doc.lines.some((l) => l.trim() === LOG_HEADER);
  doc.lines.forEach((l, i) => {
    if (l.trim() === HEADER || l.trim() === OLD_HEADER) edits.set(i, hasLog ? null : LOG_HEADER);
  });
  return replaceLines(text, edits);
}

/** Changes why a logged change moved, and whether it was a re-scope: they can be added or changed any time. */
export function setDateChangeNote(doc: Doc, line: number, note: DateMoveNote): string {
  const c = doc.dateChanges.find((x) => x.line === line);
  if (!c) return doc.text;
  const { line: _l, legacy: _g, ...rest } = c;
  const reason = note.reason?.trim();
  const next = { ...rest, ...(reason ? { reason } : { reason: undefined }), rescope: !!note.rescope, ...(note.on !== undefined ? { on: note.on } : {}) };
  return replaceLines(doc.text, new Map([[line, lineFor(doc, next)]]));
}

/** A phase whose dates changed in an edit (not logged yet). */
export interface DateMove {
  id: string;
  from: DateSpan;
  to: DateSpan;
}

/** What a person adds when logging: why it moved, and whether the work itself changed. */
export interface DateMoveNote {
  reason?: string;
  rescope?: boolean;
  /** The day it is logged on, when it should be another than the one it has (the week's report it goes in follows). */
  on?: Day;
}

/** When logging: who logs, and a note for each move (by the phase's id), or one for all of them. */
export interface DateLogNotes extends DateMoveNote {
  by?: string;
  each?: Record<string, DateMoveNote>;
}

/** An item's dates with the marks that matter in a log (only when set, so plain dates compare simply). */
function spanOf(it: Item): DateSpan {
  return { start: it.start, end: it.end, ...(it.softEnd ? { softEnd: true } : {}), ...(it.tentative ? { tentative: true } : {}) };
}

/** Pairs each phase after an edit with what it was before (by id, else the same phase on the same dates). */
function matchItems(before: Doc, after: Doc): Map<Item, Item | undefined> {
  const out = new Map<Item, Item | undefined>();
  const used = new Set<Item>();
  for (const it of after.items) {
    const b = before.itemById.get(it.id);
    if (b && !used.has(b)) { out.set(it, b); used.add(b); }
  }
  for (const it of after.items) {
    if (out.has(it)) continue;
    // An id written into the file for the first time (it had a made-up one before).
    const b = before.items.find((x) => !used.has(x) && !x.explicitId && x.initiativeId === it.initiativeId && x.phase === it.phase && x.start === it.start && x.end === it.end);
    if (b) used.add(b);
    out.set(it, b);
  }
  return out;
}

/** The phases whose dates changed between two versions of a plan (new and removed phases aren't moves). */
export function findDateMoves(beforeText: string, afterText: string): DateMove[] {
  if (beforeText === afterText) return [];
  const before = parse(beforeText);
  const after = parse(afterText);
  const out: DateMove[] = [];
  for (const [it, was] of matchItems(before, after)) {
    if (!was || (it.start === was.start && it.end === was.end)) continue;
    out.push({ id: it.id, from: spanOf(was), to: spanOf(it) });
  }
  return out;
}

/** The phases an edit marked done (they were open before). */
export function findNewlyDone(beforeText: string, afterText: string): string[] {
  if (beforeText === afterText) return [];
  return [...matchItems(parse(beforeText), parse(afterText))].filter(([it, was]) => it.done && was && !was.done).map(([it]) => it.id);
}

/** The goals an edit finished: everything in them is done now and wasn't before. Archived goals aren't asked about. */
export function findNewlyFinishedGoals(beforeText: string, afterText: string): string[] {
  if (beforeText === afterText) return [];
  const before = parse(beforeText);
  return parse(afterText).visions.filter((v) => !v.archived && goalFinished(v)).filter((v) => {
    const was = before.visions.find((x) => x.id === v.id);
    return !!was && !goalFinished(was);
  }).map((v) => v.id);
}

/** The phases an edit added, so a phase made moments ago isn't asked about while its dates are being set. */
export function findNewItems(beforeText: string, afterText: string): string[] {
  if (beforeText === afterText) return [];
  return [...matchItems(parse(beforeText), parse(afterText))].filter(([, was]) => !was).map(([it]) => it.id);
}

/** Moves waiting for an answer, plus newer ones: one per phase, from where it first was to where it is now. */
export function mergeDateMoves(earlier: DateMove[], later: DateMove[]): DateMove[] {
  const out = earlier.map((m) => ({ ...m }));
  for (const m of later) {
    const prev = out.find((p) => p.id === m.id);
    if (prev) prev.to = m.to;
    else out.push({ ...m });
  }
  return out.filter((m) => !sameDates(m.from, m.to));
}

const sameDates = (a: DateSpan, b: DateSpan) => a.start === b.start && a.end === b.end;

/**
 * Adds moves to the log, each as its own dated line with the phase's name now and the optional note. A phase already
 * logged that same day keeps a single line, from where it was first to where it is now, so a day of adjusting reads
 * as one change (and a phase moved back drops out). Returns the new text.
 */
export function logDateChanges(text0: string, moves: DateMove[], today?: Day, note: DateLogNotes = {}): string {
  let text = migrateDateLog(text0);
  for (const m of moves) {
    let doc = parse(text);
    if (!doc.itemById.has(m.id)) continue;
    const on = today ?? docToday(doc);
    const e = ensureExplicitId(doc, m.id);
    if (e.text !== text) { text = e.text; doc = parse(text); }
    const own = note.each?.[m.id] ?? note;
    const fresh: Omit<DateChange, 'line'> = {
      id: e.id, from: m.from, to: m.to, on, name: itemTitle(doc, doc.itemById.get(e.id)!),
      ...(own.reason?.trim() ? { reason: own.reason.trim() } : {}), ...(own.rescope ? { rescope: true } : {}),
      ...(note.by ? { by: note.by } : {}),
    };
    const last = [...doc.dateChanges].reverse().find((c) => c.id === e.id);
    if (last && last.on === on) {
      const both = netted(last, fresh);
      text = replaceLines(text, new Map([[last.line, sameDates(both.from, both.to) ? null : lineFor(doc, both)]]));
      continue;
    }
    text = appendToLog(text, lineFor(doc, fresh));
  }
  return text;
}

/** Two same-day changes to one phase as one: where it was first (and its name then), the latest dates, either note. */
function netted(first: DateChange, next: Omit<DateChange, 'line'>): Omit<DateChange, 'line'> {
  const reason = next.reason ?? first.reason;
  return {
    id: next.id, from: first.from, to: next.to, on: next.on, name: first.name ?? next.name,
    ...(reason ? { reason } : {}), ...(first.rescope || next.rescope ? { rescope: true } : {}),
    ...(next.by ?? first.by ? { by: next.by ?? first.by } : {}),
  };
}

/** Takes a change out of the log (deletes its line). */
export function removeDateChange(doc: Doc, line: number): string {
  return replaceLines(doc.text, new Map([[line, null]]));
}

export interface DateChangeView<C extends DateChange | DateMove = DateChange> {
  change: C;
  /** The name it had when it was logged; "Old name (now New name)" after a rename. */
  title: string;
  milestone: boolean;
  from: string;
  to: string;
  /** "2 weeks later", "Same start, ends 3 days earlier", "Re-scoped, 1 week earlier"… */
  shift: string;
  /** Days the end moved (positive = later). */
  days: number;
  /**
   * How it reads at a glance: `later` (a slip), `earlier` (the whole phase moved earlier: good news) or `same`
   * (no slip, but not progress either: a shorter phase, a new start, or a re-scope).
   */
  tone: 'later' | 'earlier' | 'same';
  /** Why it moved, if someone said. */
  reason?: string;
  rescope: boolean;
}

const amount = (n: number) => {
  const a = Math.abs(n);
  return a % 7 === 0 ? `${a / 7} week${a === 7 ? '' : 's'}` : `${a} day${a === 1 ? '' : 's'}`;
};

const way = (n: number) => `${amount(n)} ${n > 0 ? 'later' : 'earlier'}`;

const short = (day: Day) => { const { month0, date } = ymd(day); return `${MONTHS[month0]} ${date}`; };

/** How far a phase moved, by both ends: a shorter phase isn't "earlier", and a new start is said. */
function shiftOf(startDays: number, endDays: number, milestone: boolean): string {
  if (milestone || startDays === endDays) return endDays === 0 ? 'Same dates' : way(endDays);
  if (endDays === 0) return `Same end, starts ${way(startDays)}`;
  if (startDays === 0) return `Same start, ends ${way(endDays)}`;
  return `Starts ${way(startDays)}, ends ${way(endDays)}`;
}

/** A slip is a later end. Good news is a phase that moved earlier without getting shorter, and never a re-scope. */
function toneOf(startDays: number, endDays: number, rescope: boolean): DateChangeView['tone'] {
  if (endDays > 0) return 'later';
  if (rescope || endDays === 0 || startDays > endDays) return 'same';
  return 'earlier';
}

/** How a change reads to people: names, dates, how far it moved and why. */
export function describeDateChange<C extends DateChange | DateMove>(doc: Doc, c: C): DateChangeView<C> {
  const it = doc.itemById.get(c.id);
  const milestone = it ? isEvent(doc, it) : c.from.start === c.from.end && c.to.start === c.to.end;
  const fmt = (r: DateSpan) => {
    const q = r.tentative ? '?' : '';
    return milestone || r.start === r.end ? `${short(r.start)}${q}` : `${short(r.start)} – ${r.softEnd ? '~' : ''}${short(r.end)}${q}`;
  };
  // Moves waiting for an answer have no note or name yet.
  const logged: Partial<DateChange> = 'on' in c ? c : {};
  const days = c.to.end - c.from.end;
  const startDays = c.to.start - c.from.start;
  const rescope = !!logged.rescope;
  const plain = shiftOf(startDays, days, milestone);
  const shift = rescope ? `Re-scoped, ${plain[0]!.toLowerCase()}${plain.slice(1)}` : plain;
  const now = it ? itemTitle(doc, it) : undefined;
  // Company view: name the plan too ("UK launch GA (Growth)"), as changes from every team are listed together.
  const plan = it && doc.sections.find((x) => x.visionIds.includes(it.visionId))?.title;
  const name = logged.name && now && logged.name !== now ? `${logged.name} (now ${now})` : logged.name ?? now ?? c.id;
  const title = it && plan ? `${name} (${plan})` : name;
  return {
    change: c, title, milestone, from: fmt(c.from), to: fmt(c.to), shift, days,
    tone: toneOf(startDays, days, rescope), reason: logged.reason, rescope,
  };
}

/** The changes as plain text, ready to paste into a message. */
export function dateChangesText(doc: Doc, changes: DateChange[], heading = `${doc.title ?? 'Plan'}: date changes`): string {
  const rows = changes.map((c) => describeDateChange(doc, c));
  if (!rows.length) return 'No date changes.';
  // One change reads as a sentence; several as a list under a heading.
  if (rows.length === 1 && !heading) return dateChangeText(rows[0]!);
  const list = rows.map((r) => `• ${dateChangeText(r)}`);
  return (heading ? [heading, '', ...list] : list).join('\n');
}

/** One change as a line of text: "Beta: Nov 30 – Jan 8 → Dec 14 – Jan 22 (2 weeks later) — Apple asked for more". */
export function dateChangeText(v: DateChangeView<DateChange | DateMove>): string {
  return `${v.title}: ${v.from} → ${v.to} (${v.shift})${v.reason ? ` — ${v.reason}` : ''}`;
}
