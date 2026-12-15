/**
 * Edits made by touching the chart: adding, renaming, removing and linking things.
 * Like the edits in edit.ts, each one changes as few lines as it can and keeps everything else as written.
 */
import type { Day } from './dates';
import { MONTHS, ymd } from './dates';
import { alignItemLine, alignPhaseLine } from './align';
import { earliestAfter, itemTitle } from './checks';
import { formatDateFor, formatRangeFor, formatWhen, keepDates, replaceLines, rewriteHeading, shiftItem, upsertDirective } from './edit';
import { audienceLine, headingFlags, parse, slugify, tokenize } from './parse';
import { phaseLine } from './templates';
import { worklogLine } from './worklog';
import type { Doc, Freeze, Initiative, Item, Phase, PhaseStyle, Snooze, Vision } from './types';

const HEADER_WORDS = ['plan', 'gantt', 'range', 'today', 'year', 'lanes', 'brand', 'rule'];

/** An id no item uses yet, built from `base`. */
export function freshId(doc: Doc, base: string): string {
  const b = slugify(base).slice(0, 32).replace(/-+$/, '') || 'item';
  const taken = new Set(doc.items.map((i) => i.id));
  let id = b;
  for (let n = 2; taken.has(id); n++) id = `${b}-${n}`;
  return id;
}

/** Words that say nothing about which initiative it is. */
const PLAIN_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'is', 'it', 'new', 'of', 'on', 'or', 'our', 'the', 'to', 'up', 'v1', 'v2', 'via', 'with']);

/**
 * The word of an initiative's title that best tells it apart: one no other initiative uses (or the fewest do),
 * the longest of those, and never a phase's name ("launch" in "Partner launch" says nothing next to a launch phase).
 */
export function distinctiveWord(doc: Doc, ini: Initiative): string {
  const phaseWords = new Set(doc.phases.flatMap((p) => [p.id, ...slugify(p.name).split('-')]));
  const words = (t: string) => slugify(t).split('-').filter((w) => w.length > 1 && !PLAIN_WORDS.has(w) && !/^\d+$/.test(w));
  const mine = [...new Set(words(ini.title))].filter((w) => !phaseWords.has(w));
  if (!mine.length) return slugify(ini.title).split('-')[0] ?? '';
  const others = doc.initiatives.filter((i) => i.id !== ini.id).map((i) => new Set(words(i.title)));
  const shared = (w: string) => others.filter((o) => o.has(w)).length;
  return mine.map((w, at) => ({ w, at })).sort((a, b) => shared(a.w) - shared(b.w) || b.w.length - a.w.length || a.at - b.at)[0]!.w.slice(0, 24);
}

/** A short id for a new phase of an initiative: the phase and one distinctive word (`build-handelsregister`). */
export function autoId(doc: Doc, ini: Initiative | undefined, phaseId: string): string {
  const word = ini ? distinctiveWord(doc, ini) : '';
  return freshId(doc, word ? `${phaseId} ${word}` : phaseId);
}

function itemOf(doc: Doc, id: string): Item {
  const it = doc.itemById.get(id);
  if (!it) throw new Error(`No item with id "${id}"`);
  return it;
}

/** Where a line's `// comment` starts, or -1. Quoted text may contain "//". */
function commentAt(line: string): number {
  const toks = tokenize(line);
  const from = toks.length ? toks[toks.length - 1]!.end : 0;
  return line.indexOf('//', from);
}

/** Rewrites everything after an item's dates: id, label, by, after, done, fixed. */
function rewriteTail(doc: Doc, it: Item, patch: { id?: string; label?: string | null; by?: string | null; after?: string[]; lane?: number | null; snoozed?: Snooze | null }): string {
  const line = doc.lines[it.line]!;
  const end = it.whenSpan[1];
  const c = commentAt(line);
  const rest = line.slice(end, c >= 0 ? c : undefined);
  const gap = /^[ \t]*/.exec(rest)![0] || '  ';
  const id = patch.id ?? (it.explicitId ? it.id : undefined);
  const label = patch.label === undefined ? it.label : patch.label || undefined;
  const by = patch.by === undefined ? it.by : patch.by || undefined;
  const after = patch.after ?? it.after;
  const lane = patch.lane === undefined ? it.lane : patch.lane ?? undefined;
  const snoozed = patch.snoozed === undefined ? it.snoozed : patch.snoozed ?? undefined;
  const parts = [
    id, label !== undefined ? `"${label.replace(/"/g, "'")}"` : undefined, by ? `by ${/\s/.test(by.trim()) ? `"${by.trim().replace(/"/g, "'")}"` : by.trim()}` : undefined,
    lane ? `lane ${lane}` : undefined, after.length ? `after ${after.join(' ')}` : undefined, it.also?.length ? `also ${it.also.join(' ')}` : undefined, it.done ? 'done' : undefined, it.fixed ? 'fixed' : undefined,
    it.accepted ? `accepted "${it.accepted.replace(/"/g, "'")}"` : undefined,
    snoozed ? snoozeText(doc, snoozed) : undefined,
  ].filter(Boolean);
  const comment = c >= 0 ? `  ${line.slice(c)}` : '';
  const next = `${line.slice(0, end)}${parts.length ? gap + parts.join('  ') : ''}${comment}`;
  // The dates don't move within the line, so its date span still holds.
  return alignItemLine(doc, it.line, next, it.whenSpan, it.initiativeId);
}

function setTail(doc: Doc, id: string, patch: Parameters<typeof rewriteTail>[2]): string {
  const it = itemOf(doc, id);
  return replaceLines(doc.text, new Map([[it.line, rewriteTail(doc, it, patch)]]));
}

/** `snoozed until Jan 12 "why"`, with the day written so this plan reads it back the same. */
export function snoozeText(doc: Doc, z: Snooze): string {
  return `snoozed until ${formatDateFor(doc, z.until)} "${z.reason.replace(/"/g, "'").trim()}"`;
}

/**
 * Puts a phase's problems aside until a day, with why (`snoozed until Jan 12 "why"` on its line); null wakes them.
 * The reason is required: a snooze with no why is just a hidden problem.
 */
export function setItemSnoozed(doc: Doc, id: string, snoozed: Snooze | null): string {
  if (snoozed && !snoozed.reason.trim()) throw new Error('A snooze needs a reason');
  return setTail(doc, id, { snoozed });
}

/** Puts an initiative's own problems (blocked, outside its timeframe) aside until a day, with why; null wakes them. */
export function setInitiativeSnoozed(doc: Doc, initiativeId: string, snoozed: Snooze | null): string {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (!ini) throw new Error(`No initiative with id "${initiativeId}"`);
  if (snoozed && !snoozed.reason.trim()) throw new Error('A snooze needs a reason');
  return rewriteHeading(doc, ini.line, { snoozed: snoozed ? snoozeText(doc, snoozed).replace(/^snoozed until /, '') : null });
}

/** Names a phase ("Apple Pay merchant review"); empty or null goes back to the phase's own name. */
export function setItemLabel(doc: Doc, id: string, label: string | null): string {
  return setTail(doc, id, { label: label?.trim() || null });
}

/** Who an external wait depends on (`by Apple`). */
export function setItemBy(doc: Doc, id: string, by: string | null): string {
  return setTail(doc, id, { by: by?.trim() || null });
}

/** Puts a phase on a given line of its initiative (1 = top), or back to automatic with null. */
export function setItemLane(doc: Doc, id: string, lane: number | null): string {
  return setTail(doc, id, { lane: lane && lane > 0 ? Math.round(lane) : null });
}

/**
 * Adds an empty line (swimlane) to an initiative at `at` (0 = above the first line, `count` = below the last).
 * `placed` is where each of its phases is drawn now (line, from 0): every one is pinned there, those at or below
 * `at` one further down, so nothing moves by itself afterwards. The heading keeps the new count (`lanes 3`),
 * so the line stays while it is empty.
 */
export function insertLane(doc: Doc, initiativeId: string, at: number, placed: Map<string, number>, count: number): string {
  return relane(doc, initiativeId, placed, (l) => (l >= at ? l + 1 : l), count + 1);
}

/** Takes an empty line away from an initiative; the lines below it move up. Refused while anything is on it. */
export function removeLane(doc: Doc, initiativeId: string, at: number, placed: Map<string, number>, count: number): string {
  if ([...placed.values()].includes(at)) throw new Error('Only an empty line can be removed: move what is on it first');
  return relane(doc, initiativeId, placed, (l) => (l > at ? l - 1 : l), count - 1);
}

/**
 * Moves a line of an initiative, with everything on it, to another place among its lines (0 is the top); the lines
 * between move up or down one to make room.
 */
export function moveLane(doc: Doc, initiativeId: string, from: number, to: number, placed: Map<string, number>, count: number): string {
  if (from === to) return doc.text;
  const move = (l: number) => (l === from ? to : from < to && l > from && l <= to ? l - 1 : from > to && l >= to && l < from ? l + 1 : l);
  return relane(doc, initiativeId, placed, move, count);
}

function relane(doc: Doc, initiativeId: string, placed: Map<string, number>, move: (lane: number) => number, count: number): string {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (!ini) throw new Error(`No initiative with id "${initiativeId}"`);
  let text = doc.text;
  for (const it of ini.items) {
    const l = placed.get(it.id);
    if (l === undefined) continue;
    const d = parse(text);
    const cur = d.items.find((x) => x.line === it.line);
    if (cur && cur.lane !== move(l) + 1) text = setItemLane(d, cur.id, move(l) + 1);
  }
  return rewriteHeading(parse(text), ini.line, { laneCount: Math.max(1, count) });
}

/**
 * Moves a phase into an initiative (its own or another), just before one of that initiative's phases, or last with
 * null. It keeps its dates and what it waits on, and gets an id in the file first if it had none, so links to it survive.
 */
export function moveItem(doc: Doc, id: string, initiativeId: string, beforeId: string | null = null): { text: string; id: string } {
  const it = doc.itemById.get(id);
  if (!it) throw new Error(`No item with id "${id}"`);
  const target = doc.initiatives.find((i) => i.id === initiativeId);
  if (!target) throw new Error(`No initiative with id "${initiativeId}"`);
  const before = beforeId ? target.items.find((x) => x.id === beforeId) : undefined;
  if (beforeId === id) return { text: doc.text, id };
  if (it.initiativeId === initiativeId) {
    const k = target.items.findIndex((x) => x.id === id);
    if (before ? target.items[k + 1]?.id === before.id : k === target.items.length - 1) return { text: doc.text, id };
  }
  // Naming the item rewrites its own line only, so line numbers stay put; other phases are found by line.
  const named = ensureExplicitId(doc, id);
  const d = parse(named.text);
  const moving = d.itemById.get(named.id)!;
  const from = moving.line;
  // Its questions written right under it go with it.
  const n = 1 + questionsUnder(d, moving);
  const lines = d.lines.slice();
  const block = lines.splice(from, n);
  let at: number;
  if (before) at = before.line > from ? before.line - n : before.line;
  else {
    const rest = parse(lines.join('\n'));
    const ini = rest.initiatives.find((i) => i.line === (target.line > from ? target.line - n : target.line))!;
    at = blockOf(rest, ini.line, 2)[1] + 1;
  }
  lines.splice(at, 0, ...block);
  return { text: lines.join('\n'), id: named.id };
}

/** Moves a phase one place up (-1) or down (+1) among its initiative's phases. Null when it is already first or last. */
export function moveItemBy(doc: Doc, id: string, delta: -1 | 1): { text: string; id: string } | null {
  const it = doc.itemById.get(id);
  const ini = doc.initiatives.find((i) => i.id === it?.initiativeId);
  if (!it || !ini) return null;
  const k = ini.items.findIndex((x) => x.id === id);
  if (k + delta < 0 || k + delta >= ini.items.length) return null;
  return moveItem(doc, id, ini.id, delta < 0 ? ini.items[k - 1]!.id : ini.items[k + 2]?.id ?? null);
}

/** Gives an item an id in the file, so other items can wait on it. Returns the id it ends up with. */
export function ensureExplicitId(doc: Doc, id: string): { text: string; id: string } {
  const it = itemOf(doc, id);
  if (it.explicitId) return { text: doc.text, id };
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
  const next = autoId(doc, ini, it.phase);
  return { text: setTail(doc, id, { id: next }), id: next };
}

/** Makes `id` wait on `onId`. If it now starts too early, it moves later (with everything after it). */
/**
 * Makes `id` wait on `onId`. By default it is pushed later if it now starts too early; with `{ push: false }`
 * nothing moves and the plan flags the clash instead.
 */
export function addDependency(doc: Doc, id: string, onId: string, opts: { push?: boolean } = {}): string {
  if (id === onId) return doc.text;
  const e = ensureExplicitId(doc, onId);
  let d = parse(e.text);
  // Giving the other item an id can't change this one's id unless it was implicit too; look it up by line.
  const self = d.items.find((x) => x.line === itemOf(doc, id).line)!;
  if (self.after.includes(e.id)) return e.text;
  let text = setTail(d, self.id, { after: [...self.after, e.id] });
  d = parse(text);
  const it = d.items.find((x) => x.line === self.line)!;
  const dep = d.itemById.get(e.id)!;
  if (opts.push !== false && !it.fixed && it.start <= dep.end) {
    const k = dep.end + 1 - it.start;
    text = shiftItem(d, it.id, k, k).text;
  }
  return text;
}

/** True when `id` already waits on `onId`, directly or through other work: linking the other way would make a loop. */
export function waitsOn(doc: Doc, id: string, onId: string): boolean {
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = doc.itemById.get(stack.pop()!);
    if (!cur) continue;
    for (const a of cur.after) {
      if (a === onId) return true;
      if (!seen.has(a)) { seen.add(a); stack.push(a); }
    }
  }
  return false;
}

export function removeDependency(doc: Doc, id: string, onId: string): string {
  const it = itemOf(doc, id);
  return setTail(doc, id, { after: it.after.filter((a) => a !== onId) });
}

/** How many `question` lines about `it` come straight after its line (they move and go with it). */
function questionsUnder(doc: Doc, it: Item): number {
  let n = 0;
  for (;;) {
    const toks = tokenize(doc.lines[it.line + 1 + n] ?? '');
    if (toks[0]?.text !== 'question' || toks[0].quoted || toks[1]?.text !== it.id) return n;
    n++;
  }
}

/** Text for inside quotes on one line: no double quotes (they'd end it) and no line breaks. */
const quotable = (s: string) => s.replace(/"/g, "'").replace(/\s*[\r\n]+\s*/g, ' ').trim();

const questionLine = (indent: string, id: string, q: { text: string; answer?: string }) =>
  `${indent}question ${id}  "${quotable(q.text)}"${q.answer?.trim() ? `  answer "${quotable(q.answer)}"` : ''}`;

/**
 * Notes something not yet clear about a phase or launch, on a line just under it (after its other questions).
 * It gets an id in the file first if it had none, since the question names it. Returns the id it ends up with.
 */
export function addQuestion(doc: Doc, id: string, text: string): { text: string; id: string } {
  if (!quotable(text)) return { text: doc.text, id };
  const named = ensureExplicitId(doc, id);
  const d = parse(named.text);
  const it = d.itemById.get(named.id)!;
  const lines = d.lines.slice();
  lines.splice(it.line + 1 + questionsUnder(d, it), 0, questionLine('  ', named.id, { text }));
  return { text: lines.join('\n'), id: named.id };
}

/**
 * Changes one of an item's questions (by its place in `it.questions`): its wording, or its answer. An answer resolves
 * it; an empty answer (or null) opens it again.
 */
export function setQuestion(doc: Doc, id: string, index: number, patch: { text?: string; answer?: string | null }): string {
  const q = itemOf(doc, id).questions[index];
  if (!q) throw new Error(`No question ${index + 1} on "${id}"`);
  const indent = /^\s*/.exec(doc.lines[q.line]!)![0];
  const next = { text: patch.text !== undefined && quotable(patch.text) ? patch.text : q.text, answer: patch.answer === undefined ? q.answer : patch.answer ?? undefined };
  return replaceLines(doc.text, new Map([[q.line, questionLine(indent, id, next)]]));
}

/** Removes one of an item's questions (by its place in `it.questions`). */
export function removeQuestion(doc: Doc, id: string, index: number): string {
  const q = itemOf(doc, id).questions[index];
  if (!q) throw new Error(`No question ${index + 1} on "${id}"`);
  return replaceLines(doc.text, new Map([[q.line, null]]));
}

/** Removes the given ids from every `after` list. */
function dropRefs(text: string, ids: Set<string>): string {
  if (!ids.size) return text;
  const d = parse(text);
  const repl = new Map<number, string>();
  for (const it of d.items) {
    if (it.after.some((a) => ids.has(a))) repl.set(it.line, rewriteTail(d, it, { after: it.after.filter((a) => !ids.has(a)) }));
  }
  return repl.size ? replaceLines(text, repl) : text;
}

const pad = (s: string, n: number) => s + ' '.repeat(Math.max(2, n - s.length));

export interface NewItem {
  phase: string;
  start: Day;
  end: Day;
  label?: string;
  /** Ids it waits on. Items without an id in the file get one. */
  after?: string[];
  /** The line of its initiative it's drawn on (1 = top); left out, it goes where it fits. */
  lane?: number;
}

/** Adds a phase to an initiative, in date order among its phases (before the first that starts later). Returns the new item's id. */
export function insertItem(doc: Doc, initiativeId: string, spec: NewItem): { text: string; id: string } {
  let d = doc;
  let text = doc.text;
  const after: string[] = [];
  for (const a of spec.after ?? []) {
    const e = ensureExplicitId(d, a);
    text = e.text;
    d = parse(text);
    after.push(e.id);
  }
  const ini = d.initiatives.find((i) => i.id === initiativeId);
  if (!ini) throw new Error(`No initiative with id "${initiativeId}"`);
  const ph = d.phaseById.get(spec.phase);
  if (!ph) throw new Error(`No phase "${spec.phase}"`);
  const id = autoId(d, ini, ph.id);
  const single = ph.style === 'milestone' || spec.start === spec.end;
  const when = formatWhen(d, { phase: ph.id, form: single ? 'single' : 'range', softEnd: false, tentative: false }, spec.start, single ? spec.start : spec.end);
  const parts = [pad(ph.id, 10) + pad(when, 20) + id];
  if (spec.label) parts.push(`"${spec.label.replace(/"/g, "'")}"`);
  if (spec.lane && spec.lane > 1) parts.push(`lane ${Math.round(spec.lane)}`);
  if (after.length) parts.push(`after ${after.join(' ')}`);
  const whenAt = pad(ph.id, 10).length;
  // Without columns to follow, the padding above is the layout; otherwise it lines up with its initiative.
  const line = alignItemLine(d, -1, parts.join('  '), [whenAt, whenAt + when.length], ini.id);
  const later = ini.items.filter((i) => i.start > spec.start).sort((a, b) => a.line - b.line)[0];
  const last = ini.items.reduce<Item | undefined>((a, x) => (!a || x.line > a.line ? x : a), undefined);
  const at = later ? later.line : last ? last.line + 1 + questionsUnder(d, last) : ini.line + 1 + headerLines(d, ini.line);
  const lines = text.split(/\r?\n/);
  lines.splice(at, 0, line);
  return { text: lines.join('\n'), id };
}

export function deleteItem(doc: Doc, id: string): string {
  const it = itemOf(doc, id);
  // Its questions go with it: they'd only be about something that isn't there.
  const text = replaceLines(doc.text, new Map<number, string | null>([[it.line, null], ...it.questions.map((q) => [q.line, null] as [number, null])]));
  return it.explicitId ? dropRefs(text, new Set([id])) : text;
}

const isLogLine = (l: string) => /^\s*\/\/\s*(Log of date changes|Work log)/.test(l) || (tokenize(l)[0]?.text === 'moved' && !tokenize(l)[0]!.quoted)
  || worklogLine(l) === 'note' || worklogLine(l) === 'sent' || worklogLine(l) === 'review';

/**
 * Where the log of date changes starts (its `// Log of date changes` line or its first `moved` line), or the
 * number of lines when there is none. Only a log at the end of the file counts: `moved` lines elsewhere stay
 * with whatever is around them. New goals, initiatives and phases go before it, so the log stays last.
 */
export function dateLogStart(lines: string[]): number {
  let i = lines.length;
  while (i > 0 && (!lines[i - 1]!.trim() || /^\s*\/\//.test(lines[i - 1]!) || isLogLine(lines[i - 1]!))) i--;
  for (let k = i; k < lines.length; k++) if (isLogLine(lines[k]!)) return k;
  return lines.length;
}

/**
 * The lines a heading owns: from the heading to just before the next heading of the same or a higher level,
 * or before the date log at the end of the file.
 */
function blockOf(doc: Doc, line: number, level: 1 | 2): [number, number] {
  const isStop = (l: string) => (level === 1 ? /^\s*#\s/.test(l) : /^\s*#{1,2}\s/.test(l));
  const log = dateLogStart(doc.lines);
  let end = (log > line ? log : doc.lines.length) - 1;
  for (let i = line + 1; i <= end; i++) if (isStop(doc.lines[i]!)) { end = i - 1; break; }
  while (end > line && !doc.lines[end]!.trim()) end--;
  return [line, end];
}

function removeBlock(doc: Doc, [a, b]: [number, number]): string {
  const lines = doc.lines.slice();
  // Take one blank line before the block with it, so gaps don't pile up.
  const from = a > 0 && !lines[a - 1]!.trim() ? a - 1 : a;
  lines.splice(from, b - from + 1);
  return lines.join('\n');
}

/** Inserts lines after a vision's last line. Returns the text and the line index of the first inserted line. */
function appendToVision(doc: Doc, visionId: string, add: string[]): { text: string; line: number } {
  const v = doc.visions.find((x) => x.id === visionId);
  if (!v) throw new Error(`No vision with id "${visionId}"`);
  const [, end] = blockOf(doc, v.line, 1);
  const lines = doc.lines.slice();
  lines.splice(end + 1, 0, '', ...add);
  return { text: lines.join('\n'), line: end + 2 };
}

/** How many `> …` description lines come straight after the heading on line `ln`. */
function descriptionLines(doc: Doc, ln: number): number {
  let n = 0;
  while (doc.lines[ln + 1 + n]?.trim().startsWith('>')) n++;
  return n;
}

/** How many lines straight after the heading on line `ln` describe it: `> …` lines and who may see it (`public`, `internal`). */
function headerLines(doc: Doc, ln: number): number {
  let n = 0;
  for (let l = doc.lines[ln + 1]; l !== undefined && (l.trim().startsWith('>') || audienceLine(l)); l = doc.lines[ln + 1 + ++n]);
  return n;
}

/**
 * Gives a goal (`@<id>`) or an initiative (`#<id>`) a short description, written as a `> …` line under its heading.
 * Empty or null removes it.
 */
export function setDescription(doc: Doc, ref: string, description: string | null): string {
  const target = ref.startsWith('@') ? doc.visions.find((v) => v.id === ref.slice(1)) : doc.initiatives.find((i) => i.id === ref.slice(1));
  if (!target || target.line < 0 || !/^\s*#{1,2}\s/.test(doc.lines[target.line] ?? '')) throw new Error('That has no heading to describe');
  const text = (description ?? '').replace(/\s+/g, ' ').trim();
  const lines = doc.lines.slice();
  // Who may see it (public, internal) stays where it is, after the new description.
  const block = lines.slice(target.line + 1, target.line + 1 + headerLines(doc, target.line));
  lines.splice(target.line + 1, block.length, ...(text ? [`> ${text}`] : []), ...block.filter((l) => audienceLine(l)));
  return lines.join('\n');
}

/**
 * Sets who outside the team sees an initiative: `public` is what it means for customers, in their words (empty or null
 * removes it), `internal` keeps it from customers altogether. Both are written under its heading, after its description.
 */
export function setAudience(doc: Doc, initiativeId: string, patch: { public?: string | null; internal?: boolean }): string {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (!ini || ini.line < 0 || !/^\s*##\s/.test(doc.lines[ini.line] ?? '')) throw new Error('That initiative has no heading');
  const pub = patch.public === undefined ? ini.public : (patch.public ?? '').replace(/\s+/g, ' ').trim();
  const internal = patch.internal ?? !!ini.internal;
  const [, end] = blockOf(doc, ini.line, 2);
  const lines = doc.lines.slice();
  // Any public or internal lines in the initiative go; the new ones are written after its description.
  for (let i = end; i > ini.line; i--) if (audienceLine(lines[i]!)) lines.splice(i, 1);
  let at = ini.line + 1;
  while (lines[at]?.trim().startsWith('>')) at++;
  lines.splice(at, 0, ...(pub ? [`public "${pub.replace(/"/g, "'")}"`] : []), ...(internal ? ['internal'] : []));
  return lines.join('\n');
}

/** Adds `## title` at the end of a vision. Returns the heading's line, so the new initiative can be found after parsing. */
export function addInitiative(doc: Doc, visionId: string, title: string): { text: string; line: number } {
  return appendToVision(doc, visionId, [`## ${title.replace(/\n/g, ' ').trim() || 'New initiative'}`]);
}

/** The group of ideas nobody has committed to yet (every initiative is `maybe`). It always stays last. */
export function undecidedVision(doc: Doc): Doc['visions'][number] | undefined {
  return doc.visions.find((v) => v.line >= 0 && v.initiatives.length > 0 && v.initiatives.every((i) => i.maybe));
}

/**
 * Moves a goal (its heading and everything under it) to just before another goal, or after the last goal with null.
 * The Undecided group can't be moved: it is always shown at the bottom.
 */
export function moveVision(doc: Doc, visionId: string, beforeId: string | null): string {
  const v = doc.visions.find((x) => x.id === visionId);
  if (!v || v.line < 0 || !/^\s*#\s/.test(doc.lines[v.line] ?? '')) throw new Error('That goal has no heading to move');
  const und = undecidedVision(doc);
  if (und?.id === v.id || beforeId === v.id) return doc.text;
  const [a, b] = blockOf(doc, v.line, 1);
  const moved = doc.lines.slice(a, b + 1);
  const d = parse(removeBlock(doc, [a, b]));
  const order = d.visions.filter((x) => x.line >= 0 && x.id !== und?.id);
  const lines = d.lines.slice();
  const target = beforeId ? order.find((x) => x.id === beforeId) : undefined;
  if (target) {
    lines.splice(target.line, 0, ...moved, '');
    return lines.join('\n');
  }
  // Last: after the last goal (Undecided is drawn at the bottom wherever it is in the file).
  const last = order[order.length - 1];
  const at = last ? blockOf(d, last.line, 1)[1] + 1 : d.visions.find((x) => x.id === und?.id)?.line;
  if (at === undefined) return insertAtEnd(lines, moved).text;
  lines.splice(at, 0, '', ...moved);
  return lines.join('\n');
}

/** The goals that can be reordered, in order: every goal with a heading except Undecided. */
export function movableVisions(doc: Doc): Doc['visions'] {
  const und = undecidedVision(doc);
  return doc.visions.filter((v) => v.line >= 0 && v.id !== und?.id);
}

/** Moves a goal one place up (-1) or down (+1). Returns null when it is already first or last. */
export function moveVisionBy(doc: Doc, visionId: string, delta: -1 | 1): string | null {
  const order = movableVisions(doc);
  const i = order.findIndex((v) => v.id === visionId);
  if (i < 0 || i + delta < 0 || i + delta >= order.length) return null;
  return moveVision(doc, visionId, delta < 0 ? order[i - 1]!.id : order[i + 2]?.id ?? null);
}

/** Adds `# title`: before an "Undecided" group if there is one, otherwise at the end. */
export function addVision(doc: Doc, title: string): { text: string; line: number } {
  const undecided = undecidedVision(doc);
  const lines = doc.lines.slice();
  const heading = `# ${title.replace(/\n/g, ' ').trim() || 'New goal'}`;
  if (undecided) {
    lines.splice(undecided.line, 0, heading, '');
    return { text: lines.join('\n'), line: undecided.line };
  }
  return insertAtEnd(lines, [heading]);
}

/** Adds lines at the end of the plan: after the last goal, before the date log if there is one. */
function insertAtEnd(lines: string[], add: string[]): { text: string; line: number } {
  const log = dateLogStart(lines);
  let from = log;
  while (from > 0 && !lines[from - 1]!.trim()) from--;
  // A blank line before and one after (which also keeps it apart from the log).
  lines.splice(from, log - from, '', ...add, '');
  return { text: lines.join('\n'), line: from + 1 };
}

export function renameVision(doc: Doc, visionId: string, title: string): string {
  const v = doc.visions.find((x) => x.id === visionId);
  if (!v || v.line < 0 || !/^\s*#\s/.test(doc.lines[v.line] ?? '')) throw new Error('That goal has no heading to rename');
  const line = doc.lines[v.line]!;
  const c = /\s+\/\/.*$/.exec(line)?.[0] ?? '';
  return replaceLines(doc.text, new Map([[v.line, `# ${title.trim()}${v.archived ? '  archived' : ''}${c}`]]));
}

/** Archives a goal (`# Title  archived`), or brings it back. */
export function setVisionArchived(doc: Doc, visionId: string, archived: boolean): string {
  const v = doc.visions.find((x) => x.id === visionId);
  if (!v || v.line < 0 || !/^\s*#\s/.test(doc.lines[v.line] ?? '')) throw new Error('That goal has no heading to archive');
  const c = /\s+\/\/.*$/.exec(doc.lines[v.line]!)?.[0] ?? '';
  return replaceLines(doc.text, new Map([[v.line, `# ${v.title}${archived ? '  archived' : ''}${c}`]]));
}

/** Whether everything planned in a goal is done: each initiative has work and all of it is finished (one with no work yet is still ahead). */
export function goalFinished(v: Vision): boolean {
  return v.initiatives.length > 0 && v.initiatives.every((i) => i.items.length > 0 && i.items.every((it) => it.done));
}

export function renameInitiative(doc: Doc, initiativeId: string, title: string): string {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (!ini) throw new Error(`No initiative with id "${initiativeId}"`);
  const base = baseOf(doc, ini.line);
  const rest = base.startsWith(ini.title) ? base.slice(ini.title.length) : '';
  return rewriteHeading(doc, ini.line, { base: `${title.trim()}${rest}` });
}

function baseOf(doc: Doc, line: number): string {
  const m = /^\s*##\s+(.*?)(\s*\/\/.*)?$/.exec(doc.lines[line]!)!;
  return headingFlags(m[1]!, doc.phaseById).base;
}

/** Sets (or clears, with null) an initiative's planned timeframe. An undecided initiative becomes committed. */
export function setInitiativeWindow(doc: Doc, initiativeId: string, win: { start: Day; end: Day } | null): string {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (!ini) throw new Error(`No initiative with id "${initiativeId}"`);
  const base = win ? `${ini.title}  ${formatRangeFor(doc, win.start, Math.max(win.start, win.end))}` : ini.title;
  return rewriteHeading(doc, ini.line, { base });
}

/** Moves an initiative (heading and phases) to the end of another vision. */
/**
 * Moves an initiative (its heading and phases) into a goal: just before another of that goal's initiatives,
 * or to the end of the goal when `beforeId` is null or left out.
 */
export function moveInitiative(doc: Doc, initiativeId: string, visionId: string, beforeId: string | null = null): string {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (!ini) throw new Error(`No initiative with id "${initiativeId}"`);
  if (beforeId === initiativeId) return doc.text;
  const v = doc.visions.find((x) => x.id === visionId);
  if (ini.visionId === visionId) {
    const sibs = v!.initiatives;
    const i = sibs.findIndex((x) => x.id === initiativeId);
    if ((beforeId === null && i === sibs.length - 1) || (beforeId !== null && sibs[i + 1]?.id === beforeId)) return doc.text;
  }
  const block = blockOf(doc, ini.line, 2);
  const moved = doc.lines.slice(block[0], block[1] + 1);
  const d = parse(removeBlock(doc, block));
  const target = beforeId ? d.initiatives.find((x) => x.id === beforeId && x.visionId === visionId) : undefined;
  if (target) {
    const lines = d.lines.slice();
    lines.splice(target.line, 0, ...moved, '');
    return lines.join('\n');
  }
  return appendToVision(d, visionId, moved).text;
}

/** Moves an initiative one place up (-1) or down (+1) within its goal. Returns null when it is already first or last. */
export function moveInitiativeBy(doc: Doc, initiativeId: string, delta: -1 | 1): string | null {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  const sibs = doc.visions.find((v) => v.id === ini?.visionId)?.initiatives ?? [];
  const i = sibs.findIndex((x) => x.id === initiativeId);
  if (!ini || i < 0 || i + delta < 0 || i + delta >= sibs.length) return null;
  return moveInitiative(doc, ini.id, ini.visionId, delta < 0 ? sibs[i - 1]!.id : sibs[i + 2]?.id ?? null);
}

export function deleteInitiative(doc: Doc, initiativeId: string): string {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (!ini) throw new Error(`No initiative with id "${initiativeId}"`);
  const ids = new Set(ini.items.filter((i) => i.explicitId).map((i) => i.id));
  return dropRefs(removeBlock(doc, blockOf(doc, ini.line, 2)), ids);
}

export function deleteVision(doc: Doc, visionId: string): string {
  const v = doc.visions.find((x) => x.id === visionId);
  if (!v || v.line < 0) throw new Error(`No vision with id "${visionId}"`);
  const ids = new Set(v.initiatives.flatMap((i) => i.items).filter((i) => i.explicitId).map((i) => i.id));
  return dropRefs(removeBlock(doc, blockOf(doc, v.line, 1)), ids);
}

/** Where new header lines go: after plan/range/brand/… lines, before the process and the headings. */
function headerEnd(lines: string[]): number {
  let at = 0;
  lines.forEach((l, i) => {
    const h = tokenize(l)[0]?.text;
    if (h && HEADER_WORDS.includes(h) && !l.trim().startsWith('#')) at = i + 1;
  });
  return at;
}

/** A plan without phase lines uses the default process; write it out so its phases can be edited. */
export function materializeProcess(doc: Doc): string {
  if (doc.phases.some((p) => p.line >= 0)) return doc.text;
  const lines = doc.lines.slice();
  const at = headerEnd(lines);
  lines.splice(at, 0, '', `process "${doc.processName ?? 'Our process'}"`, ...doc.phases.map((p) => phaseLine(p)));
  return lines.join('\n');
}

export type PhasePatch = Partial<Pick<Phase, 'name' | 'color' | 'style' | 'required' | 'anywhere'>>;

export function setPhase(doc: Doc, phaseId: string, patch: PhasePatch): string {
  let d = doc;
  if (!d.phases.some((p) => p.line >= 0)) d = parse(materializeProcess(d));
  const ph = d.phaseById.get(phaseId);
  if (!ph || ph.line < 0) throw new Error(`No phase "${phaseId}"`);
  const line = d.lines[ph.line]!;
  const c = commentAt(line);
  const name = (patch.name ?? ph.name).replace(/"/g, "'").trim() || ph.name;
  // Until work uses it, a phase's id follows its name, so "New phase" renamed to "Design QA" isn't left as `new-phase`.
  // Once work uses it, the id stays: every line of that work names it.
  const renamed = name !== ph.name && !d.items.some((i) => i.phase === ph.id);
  const id = renamed ? phaseIdFor(d, name, ph.id) : ph.id;
  const next = alignPhaseLine(d, ph.line, phaseLine({ ...ph, ...patch, id, name }));
  const repl = new Map<number, string | null>([[ph.line, `${next}${c >= 0 ? `  ${line.slice(c)}` : ''}`]]);
  if (id !== ph.id) for (const r of d.rules) repl.set(r.line, renameWord(d.lines[r.line]!, ph.id, id));
  return replaceLines(d.text, repl);
}

/** An id for a phase called `name` that no other phase uses (`except` is the phase being renamed). */
function phaseIdFor(doc: Doc, name: string, except?: string): string {
  const taken = new Set(doc.phases.map((p) => p.id).filter((p) => p !== except));
  const base = slugify(name).slice(0, 16).replace(/-+$/, '') || 'phase';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}${n}`;
  return id;
}

/** In a rule line (`rule buffer 2w before launch`), replaces the phase `from` with `to`. */
function renameWord(line: string, from: string, to: string): string {
  let out = line;
  for (const t of tokenize(line).slice(3).reverse()) if (!t.quoted && t.text === from) out = out.slice(0, t.start) + to + out.slice(t.end);
  return out;
}

/** Adds a phase to the process, before its first milestone (launches usually come last). Returns its id. */
export function addPhase(doc: Doc, spec: { name: string; color: string; style?: PhaseStyle; required?: boolean; anywhere?: boolean }): { text: string; id: string } {
  const d = doc.phases.some((p) => p.line >= 0) ? doc : parse(materializeProcess(doc));
  const id = phaseIdFor(d, spec.name);
  const line = alignPhaseLine(d, -1, phaseLine({ id, name: spec.name, color: spec.color, style: spec.style ?? 'solid', required: !!spec.required, anywhere: !!spec.anywhere }));
  const ms = d.phases.find((p) => p.style === 'milestone' && p.line >= 0);
  const at = ms ? ms.line : Math.max(...d.phases.map((p) => p.line)) + 1;
  const lines = d.lines.slice();
  lines.splice(at, 0, line);
  return { text: lines.join('\n'), id };
}

/** Removes a phase nothing uses. */
export function removePhase(doc: Doc, phaseId: string): string {
  if (doc.items.some((i) => i.phase === phaseId)) throw new Error('This phase is in use');
  const d = doc.phases.some((p) => p.line >= 0) ? doc : parse(materializeProcess(doc));
  const ph = d.phaseById.get(phaseId);
  if (!ph) return doc.text;
  return replaceLines(d.text, new Map([[ph.line, null]]));
}

/** Sets the "buffer before launch" rule (`rule buffer 2w before launch`), or removes it with null. */
export function setBufferRule(doc: Doc, rule: { days: number; phase: string } | null): string {
  const lines = doc.lines.slice();
  const idx = lines.findIndex((l) => { const t = tokenize(l); return t[0]?.text === 'rule' && t[1]?.text === 'buffer'; });
  const line = rule ? `rule buffer ${rule.days % 7 === 0 ? `${rule.days / 7}w` : `${rule.days}d`} before ${rule.phase}` : null;
  if (idx >= 0) {
    if (line === null) lines.splice(idx, 1);
    else lines[idx] = line;
  } else if (line !== null) {
    lines.splice(headerEnd(lines), 0, line);
  }
  return lines.join('\n');
}

/** `Aug 2026 .. Mar 2027` for the given days (whole months): the value of a `range` line, never quoted. */
export function rangeLine(start: Day, end: Day): string {
  const s = ymd(start), e = ymd(end);
  return `${MONTHS[s.month0]} ${s.year} .. ${MONTHS[e.month0]} ${e.year}`;
}

/**
 * Sets the months the chart shows (`range Dec 2026 .. Dec 2027`), or removes the line with null so the chart fits
 * the plan. The range also decides which year a date written without one falls in, so any line that would now
 * read as another year gets its year written out: changing the range never moves work.
 */
export function setRange(doc: Doc, range: { start: Day; end: Day } | null): string {
  const text = upsertDirective(doc.text, ['range'], range ? rangeLine(range.start, range.end) : null);
  return keepDates(doc, text);
}

/** Something that waits on a phase: its name, and the team whose plan it is in (none for this plan). */
export interface Dependant { title: string; team?: string }

/**
 * What waits on `id`, so deleting it would cut those links: work in this plan, and work in other teams' plans that
 * waits on `<team>:<id>` (when those plans are known, as after opening this plan from the company view).
 */
export function whatWaitsOn(doc: Doc, id: string, others: Array<{ team: string; name?: string; doc: Doc }> = [], team?: string): Dependant[] {
  const it = doc.itemById.get(id);
  if (!it?.explicitId) return [];
  const here = doc.items.filter((x) => x.after.includes(id)).map((x) => ({ title: itemTitle(doc, x) }));
  const ref = team ? `${team}:${id}` : null;
  const there = ref ? others.filter((o) => o.team !== team).flatMap((o) => o.doc.items.filter((x) => x.after.includes(ref)).map((x) => ({ title: itemTitle(o.doc, x), team: o.name ?? o.team }))) : [];
  return [...here, ...there];
}

/** How many days too early `id` would start if it waited on `onId` (0 when it can already be where it is). */
export function linkClash(doc: Doc, id: string, onId: string): number {
  const it = doc.itemById.get(id);
  const on = doc.itemById.get(onId);
  if (!it || !on) return 0;
  return Math.max(0, earliestAfter(doc, on, it) - it.start);
}

/** A release freeze as the Customise dialog edits it. */
export interface FreezeSpec {
  name: string;
  start: Day;
  end: Day;
  /** The goal it is for; null or unset: the whole plan. */
  visionId?: string | null;
  /** The phases it stops; null or unset: the plan's milestone phases (launches). An empty list stops nothing. */
  stops?: string[] | null;
}

/** The `freeze` line for a spec. What it stops is left out when it's the default (the plan's milestone phases). */
export function freezeLineFor(doc: Doc, spec: FreezeSpec): string {
  const name = spec.name.replace(/"/g, "'").trim() || 'Release freeze';
  const end = Math.max(spec.start, spec.end);
  const def = doc.phases.filter((p) => p.style === 'milestone').map((p) => p.id);
  const stops = spec.stops ? doc.phases.map((p) => p.id).filter((id) => spec.stops!.includes(id)) : null;
  const same = !stops || (stops.length === def.length && stops.every((id) => def.includes(id)));
  const tail = same ? '' : stops.length === 0 ? '  stops none' : `  stops ${stops.join(' ')}`;
  return `freeze "${name}"  ${formatRangeFor(doc, spec.start, end)}${tail}`;
}

/**
 * Adds a release freeze (`at` null), changes the one written on line `at`, or removes it (`spec` null). A freeze for
 * the whole plan goes with the plan's other freezes near the top; one for a goal goes right under the goal's heading.
 */
export function setFreeze(doc: Doc, at: number | null, spec: FreezeSpec | null): string {
  const old = at === null ? undefined : doc.freezes.find((f) => f.line === at);
  if (at !== null && !old) throw new Error(`No freeze on line ${at + 1}`);
  const scopeOf = (f: Freeze) => (f.visionIds?.length === 1 ? f.visionIds[0]! : null);
  const without = () => doc.lines.filter((_, i) => i !== at).join('\n');
  if (!spec) return without();
  const line = freezeLineFor(doc, spec);
  const scope = spec.visionId ?? null;
  // Same place: rewrite the line where it is.
  if (old && scopeOf(old) === scope) return doc.lines.map((l, i) => (i === at ? line : l)).join('\n');
  const d = old ? parse(without(), { today: doc.today }) : doc;
  const lines = [...d.lines];
  let pos: number;
  if (scope) {
    const v = d.visions.find((x) => x.id === scope);
    if (!v) throw new Error(`No goal with id "${scope}"`);
    pos = v.line + 1 + descriptionLines(d, v.line);
    while (tokenize(lines[pos] ?? '')[0]?.text === 'freeze') pos++;
  } else {
    const mine = d.freezes.filter((f) => !f.visionIds);
    pos = mine.length ? mine[mine.length - 1]!.line + 1 : headerEnd(lines);
  }
  lines.splice(pos, 0, line);
  return lines.join('\n');
}
