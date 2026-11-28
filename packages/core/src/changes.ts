import { type Day, MONTHS, ymd } from './dates';
import { docToday, parse } from './parse';
import { replaceLines } from './edit';
import { ensureExplicitId } from './authoring';
import { isEvent, itemTitle } from './checks';
import type { DateChange, Doc, Item } from './types';

/**
 * The log of date changes to share with stakeholders.
 *
 * When a phase's dates change, the app asks whether to log it. A logged change is a `moved` line at the end of
 * the file: what moved, from when, to when. Several logged moves of one phase before it is shared collapse into
 * one ("from where it was when last shared, to where it is now"), and logging a move back removes the line.
 * Delete a line to leave that change out; `shared` marks changes already communicated.
 */

const HEADER = '// Date changes to share. Delete a line to leave it out; "shared" marks ones already communicated.';

/** A full date, year and all, so logged changes never depend on the plan's range. */
function fullDate(day: Day): string {
  const { year, month0, date } = ymd(day);
  return `${MONTHS[month0]} ${date} ${year}`;
}

function span(r: { start: Day; end: Day }): string {
  return r.start === r.end ? fullDate(r.start) : `${fullDate(r.start)} .. ${fullDate(r.end)}`;
}

export function dateChangeLine(c: Pick<DateChange, 'id' | 'from' | 'to' | 'on' | 'shared'>): string {
  return `moved ${c.id}  ${span(c.from)}  to  ${span(c.to)}  on ${fullDate(c.on)}${c.shared ? '  shared' : ''}`;
}

/** A phase whose dates changed in an edit (not logged yet). */
export interface DateMove {
  id: string;
  from: { start: Day; end: Day };
  to: { start: Day; end: Day };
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
    out.push({ id: it.id, from: { start: was.start, end: was.end }, to: { start: it.start, end: it.end } });
  }
  return out;
}

/** Moves waiting for an answer, plus newer ones: one per phase, from where it first was to where it is now. */
export function mergeDateMoves(earlier: DateMove[], later: DateMove[]): DateMove[] {
  const out = earlier.map((m) => ({ ...m }));
  for (const m of later) {
    const prev = out.find((p) => p.id === m.id);
    if (prev) prev.to = m.to;
    else out.push({ ...m });
  }
  return out.filter((m) => m.from.start !== m.to.start || m.from.end !== m.to.end);
}

/** Writes moves to the log (merging with what's logged and not shared yet). Returns the new text. */
export function logDateChanges(text0: string, moves: DateMove[], today?: Day): string {
  let text = text0;
  for (const m of moves) {
    let doc = parse(text);
    if (!doc.itemById.has(m.id)) continue;
    const on = today ?? docToday(doc);
    const e = ensureExplicitId(doc, m.id);
    if (e.text !== text) { text = e.text; doc = parse(text); }
    const open = doc.dateChanges.find((c) => c.id === e.id && !c.shared);
    const from = open ? open.from : m.from;
    const back = from.start === m.to.start && from.end === m.to.end;
    if (open) {
      text = replaceLines(text, new Map([[open.line, back ? null : dateChangeLine({ id: e.id, from, to: m.to, on, shared: false })]]));
    } else if (!back) {
      const line = dateChangeLine({ id: e.id, from, to: m.to, on, shared: false });
      const trimmed = text.replace(/\s+$/, '');
      text = doc.dateChanges.length || text.includes(HEADER) ? `${trimmed}\n${line}\n` : `${trimmed}\n\n${HEADER}\n${line}\n`;
    }
  }
  return text;
}

/** Leaves a recorded change out (deletes its line). */
export function removeDateChange(doc: Doc, line: number): string {
  return replaceLines(doc.text, new Map([[line, null]]));
}

/** Marks every change not yet shared as shared. */
export function markDateChangesShared(doc: Doc): string {
  const edits = new Map<number, string>();
  for (const c of doc.dateChanges) if (!c.shared) edits.set(c.line, dateChangeLine({ ...c, shared: true }));
  return edits.size ? replaceLines(doc.text, edits) : doc.text;
}

export interface DateChangeView<C extends DateChange | DateMove = DateChange> {
  change: C;
  title: string;
  milestone: boolean;
  from: string;
  to: string;
  /** "2 weeks later", "3 days earlier", "same end, starts 1 week later"… */
  shift: string;
  /** Days the end moved (positive = later). */
  days: number;
}

const amount = (n: number) => {
  const a = Math.abs(n);
  return a % 7 === 0 ? `${a / 7} week${a === 7 ? '' : 's'}` : `${a} day${a === 1 ? '' : 's'}`;
};

const short = (day: Day) => { const { month0, date } = ymd(day); return `${MONTHS[month0]} ${date}`; };

/** How a change reads to people: names, dates and how far it moved. */
export function describeDateChange<C extends DateChange | DateMove>(doc: Doc, c: C): DateChangeView<C> {
  const it = doc.itemById.get(c.id);
  const milestone = it ? isEvent(doc, it) : c.from.start === c.from.end && c.to.start === c.to.end;
  const fmt = (r: { start: Day; end: Day }) => (milestone || r.start === r.end ? short(r.start) : `${short(r.start)} – ${short(r.end)}`);
  const days = c.to.end - c.from.end;
  const startDays = c.to.start - c.from.start;
  const shift = days === 0
    ? (startDays === 0 ? 'Same dates' : `Same end, starts ${amount(startDays)} ${startDays > 0 ? 'later' : 'earlier'}`)
    : `${amount(days)} ${days > 0 ? 'later' : 'earlier'}`;
  return { change: c, title: it ? itemTitle(doc, it) : c.id, milestone, from: fmt(c.from), to: fmt(c.to), shift, days };
}

/** The changes as plain text, ready to paste into a message. */
export function dateChangesText(doc: Doc, changes: DateChange[]): string {
  const rows = changes.map((c) => describeDateChange(doc, c));
  if (!rows.length) return 'No date changes.';
  const head = `${doc.title ?? 'Plan'}: date changes`;
  return [head, '', ...rows.map((r) => `• ${r.title}: ${r.from} → ${r.to} (${r.shift})`)].join('\n');
}
