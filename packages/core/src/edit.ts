import { type Day, MONTHS, resolveYear, ymd } from './dates';
import { headingFlags, parse as parseDoc, rangeYears, tokenize } from './parse';
import { dependentsOf, earliestAfter, isEvent } from './checks';
import type { Doc, Item, LaneMode } from './types';
import { alignItemLine } from './align';

const short = (day: Day) => { const { month0, date } = ymd(day); return `${MONTHS[month0]} ${date}`; };

/**
 * Formats a day the way a person would write it in this file: "Nov 18", or "Nov 18 2027" when the file would
 * otherwise read it as another year. Uses the parser's own rule, so the date always reads back the same.
 */
export function formatDateFor(doc: Doc, day: Day): string {
  const { year, month0, date } = ymd(day);
  return resolveYear(month0, date, doc.yearWindow) === year ? short(day) : `${short(day)} ${year}`;
}

/**
 * "Nov 18 .. Feb 2" for a from–to pair, with the fewest years that make it read back as these days:
 * none, then the end's ("Nov 18 .. Feb 2 2028"), then the start's, then both. `mark` goes before the end (`~`).
 */
export function formatRangeFor(doc: Doc, start: Day, end: Day, mark = '', months = false): string {
  const s = ymd(start), e = ymd(end);
  const reads = (sy?: number, ey?: number) => {
    const a = { month0: s.month0, date: months ? undefined : s.date, year: sy };
    const [ya, yb] = rangeYears(a, { month0: e.month0, year: ey }, doc.yearWindow);
    return ya === s.year && yb === e.year;
  };
  const [sy, ey] = ([[undefined, undefined], [undefined, e.year], [s.year, undefined]] as const)
    .find(([a, b]) => reads(a, b)) ?? [s.year, e.year];
  const text = (d: Day) => (months ? MONTHS[ymd(d).month0]! : short(d));
  return `${text(start)}${sy ? ` ${sy}` : ''} .. ${mark}${text(end)}${ey ? ` ${ey}` : ''}`;
}

/** A heading's timeframe or maybe window: whole months as "Nov .. Jan" (or "Nov"), other spans as days. */
function formatSpanFor(doc: Doc, start: Day, end: Day): string {
  const s = ymd(start), e = ymd(end + 1);
  if (s.date !== 1 || e.date !== 1) return formatRangeFor(doc, start, end);
  if (s.month0 === ymd(end).month0 && s.year === ymd(end).year) {
    return resolveYear(s.month0, undefined, doc.yearWindow) === s.year ? MONTHS[s.month0]! : `${MONTHS[s.month0]} ${s.year}`;
  }
  return formatRangeFor(doc, start, end, '', true);
}

/**
 * Rewrites the lines of `text` whose dates would read differently than they did in `before` (after a change to
 * the `range`, which decides where yearless dates land), writing the years they now need. So changing the range
 * never moves work. Recorded `moved` lines are left alone: the app writes them with full years.
 */
export function keepDates(before: Doc, text: string): string {
  const after = parseDoc(text, { today: before.today });
  const repl = new Map<number, string>();
  for (const it of before.items) {
    const now = after.itemById.get(it.id);
    if (now && (now.start !== it.start || now.end !== it.end)) repl.set(now.line, rewriteWhen(after, now, it.start, it.end));
  }
  before.initiatives.forEach((ini, i) => {
    const now = after.initiatives[i];
    if (!now || now.line < 0 || repl.has(now.line)) return;
    const was = ini.window ?? (ini.maybe?.start !== undefined ? { start: ini.maybe.start, end: ini.maybe.end! } : undefined);
    const is = now.window ?? (now.maybe?.start !== undefined ? { start: now.maybe.start, end: now.maybe.end! } : undefined);
    if (!was || !is || (was.start === is.start && was.end === is.end)) return;
    const base = `${now.title}  ${now.maybe ? 'maybe ' : ''}${formatSpanFor(after, was.start, was.end)}`;
    repl.set(now.line, rewriteHeading(after, now.line, { base }).split(/\r?\n/)[now.line]!);
  });
  return repl.size ? replaceLines(text, repl) : text;
}

/**
 * An item's dates as the plan writes them. A latest end (`~+8w`, `~Feb 13`) keeps how far it runs past the likely
 * end, so moving or stretching the bar moves it along.
 */
export function formatWhen(doc: Doc, it: Pick<Item, 'phase' | 'form' | 'softEnd' | 'tentative'> & { end?: Day; latest?: Day }, start: Day, end: Day): string {
  const milestone = doc.phaseById.get(it.phase)?.style === 'milestone';
  const q = it.tentative ? '?' : '';
  if (milestone || (it.form === 'single' && start === end)) return `${formatDateFor(doc, start)}${q}`;
  const len = end - start + 1;
  const latest = it.latest !== undefined && it.end !== undefined ? it.latest + (end - it.end) : undefined;
  const dur = (n: number) => (n % 7 === 0 ? `${n / 7}w` : `${n}d`);
  if (it.form === 'duration') {
    if (latest !== undefined) {
      const hi = latest - start + 1;
      return len % 7 === 0 && hi % 7 === 0 ? `${formatDateFor(doc, start)}${q} +${len / 7}w..${hi / 7}w` : `${formatDateFor(doc, start)}${q} +${len}d..${hi}d`;
    }
    return `${formatDateFor(doc, start)}${q} +${dur(len)}`;
  }
  return `${formatRangeFor(doc, start, end, it.softEnd ? '~' : '')}${q}${latest !== undefined ? ` ~${formatAfter(doc, end, latest)}` : ''}`;
}

/** A day written after another, as the parser reads it there: its year only when it isn't the first one round. */
function formatAfter(doc: Doc, from: Day, day: Day): string {
  const f = ymd(from), d = ymd(day);
  const [, y] = rangeYears({ month0: f.month0, date: f.date, year: f.year }, { month0: d.month0 }, doc.yearWindow);
  return y === d.year ? short(day) : `${short(day)} ${d.year}`;
}

/** Applies replacements keyed by 0-based line index. `null` deletes the line. */
export function replaceLines(text: string, replacements: Map<number, string | null>): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  lines.forEach((l, i) => {
    if (!replacements.has(i)) out.push(l);
    else {
      const r = replacements.get(i);
      if (r !== null && r !== undefined) out.push(r);
    }
  });
  return out.join('\n');
}

function rewriteWhen(doc: Doc, it: Item, start: Day, end: Day, next = formatWhen(doc, it, start, end)): string {
  const line = doc.lines[it.line]!;
  const [a, b] = it.whenSpan;
  let rest = line.slice(b);
  const lead = /^[ \t]*/.exec(rest)![0].length;
  if (lead > 0 && rest.length > lead) {
    // Keep columns aligned: absorb or add padding after the date.
    const diff = next.length - (b - a);
    const keep = Math.max(1, lead - diff);
    rest = ' '.repeat(keep) + rest.slice(lead);
  }
  // Then line up with the rest of the initiative, where it keeps columns (a longer date can push them along).
  return alignItemLine(doc, it.line, line.slice(0, a) + next + rest, [a, a + next.length], it.initiativeId);
}

/**
 * Makes a milestone happen when what it waits on is ready (`when ready` in place of its date), or gives it back a
 * date: the day it is on now.
 */
export function setReady(doc: Doc, id: string, ready: boolean): string {
  const it = doc.itemById.get(id);
  if (!it) throw new Error(`No item with id "${id}"`);
  if (!!it.ready === ready) return doc.text;
  // An agreed date can't also float: drop `fixed` first.
  const d = ready && it.fixed ? parseDoc(setFlag(doc, id, 'fixed', false)) : doc;
  const cur = d.itemById.get(id)!;
  return replaceLines(d.text, new Map([[cur.line, rewriteWhen(d, cur, cur.start, cur.end, ready ? 'when ready' : undefined)]]));
}

/**
 * Changes what kind of timeline an item is (its phase: Build, Beta, Launch…), keeping its dates. A bar that becomes a
 * launch keeps its start; a launch that becomes a bar runs for three weeks from its day, and no longer happens "when
 * ready" (only a launch can).
 */
export function setItemPhase(doc: Doc, id: string, phaseId: string): string {
  const it = doc.itemById.get(id);
  if (!it) throw new Error(`No item with id "${id}"`);
  const to = doc.phaseById.get(phaseId);
  if (!to) throw new Error(`No phase with id "${phaseId}"`);
  if (it.phase === phaseId) return doc.text;
  // Between a bar and a launch, the dates change shape first (on the line as it reads now), then the phase.
  let d = doc;
  const now = to.style === 'milestone';
  if ((doc.phaseById.get(it.phase)?.style === 'milestone') !== now) {
    const end = now ? it.start : it.start + 20;
    const next = now && it.ready ? 'when ready' : formatWhen(doc, { ...it, phase: phaseId, form: now ? it.form : 'range' }, it.start, end);
    d = parseDoc(replaceLines(doc.text, new Map([[it.line, rewriteWhen(doc, it, it.start, end, next)]])), { today: doc.today });
  }
  const line = d.lines[it.line]!;
  const m = /^([ \t]*)(\S+)([ \t]*)/.exec(line);
  if (!m || m[2] !== it.phase) throw new Error(`Can't find the phase of "${id}" on its line`);
  // Keep the columns after it where they were, as long as there's room.
  const pad = ' '.repeat(Math.max(1, m[3]!.length - (phaseId.length - it.phase.length)));
  return replaceLines(d.text, new Map([[it.line, m[1]! + phaseId + (m[3] ? pad : '') + line.slice(m[0].length)]]));
}

export function setItemDates(doc: Doc, id: string, start: Day, end: Day): string {
  const it = doc.itemById.get(id);
  if (!it) throw new Error(`No item with id "${id}"`);
  return replaceLines(doc.text, new Map([[it.line, rewriteWhen(doc, it, start, Math.max(start, end))]]));
}

export interface Move {
  id: string;
  from: { start: Day; end: Day };
  to: { start: Day; end: Day };
}

/**
 * Moves an item. With `cascade`, when its end moves later, everything that
 * (transitively) waits on it moves later by the same amount.
 * `startDelta`/`endDelta` allow stretching (e.g. +14 on the end only).
 */
export function shiftItem(doc: Doc, id: string, startDelta: number, endDelta: number = startDelta, cascade = true): { text: string; moves: Move[]; blocked: string[] } {
  const root = doc.itemById.get(id);
  if (!root) throw new Error(`No item with id "${id}"`);
  const moves = new Map<string, Move>();
  const milestone = (it: Item) => isEvent(doc, it);
  const rootEnd = milestone(root) ? root.start + startDelta : root.end + endDelta;
  moves.set(root.id, { id: root.id, from: { start: root.start, end: root.end }, to: { start: root.start + startDelta, end: rootEnd } });
  const blocked = new Set<string>();
  const push = cascade ? Math.max(0, (milestone(root) ? startDelta : endDelta)) : 0;
  if (push > 0) {
    const queue = [root];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const dep of dependentsOf(doc, cur.id)) {
        if (moves.has(dep.id) || dep.done) continue;
        if (dep.fixed) { blocked.add(dep.id); continue; }
        moves.set(dep.id, { id: dep.id, from: { start: dep.start, end: dep.end }, to: { start: dep.start + push, end: dep.end + push } });
        queue.push(dep);
      }
    }
  }
  const repl = new Map<number, string>();
  for (const m of moves.values()) {
    const it = doc.itemById.get(m.id)!;
    // A "when ready" milestone moves by itself with what it waits on: its line stays as it is.
    if (it.ready && it.id !== root.id) continue;
    repl.set(it.line, rewriteWhen(doc, it, m.to.start, m.to.end));
  }
  return { text: replaceLines(doc.text, repl), moves: [...moves.values()], blocked: [...blocked] };
}

/** Something that waits on a phase whose dates are changing, and where it would have to go so it doesn't start too early. */
export interface Ripple {
  id: string;
  from: { start: Day; end: Day };
  to: { start: Day; end: Day };
  /** What it waits on that pushes it. */
  because: string;
  /** An agreed date: it can't move, so it would clash instead. */
  fixed?: boolean;
  /** A "when ready" milestone: it moves by itself, nothing to write. */
  auto?: boolean;
}

/**
 * Giving `id` the dates `start`..`end`: what waits on it, all the way down, would start before what it waits on is
 * finished, and the dates each would need (moved just far enough, keeping its length). Work already done stays.
 * `keep` is work to leave where it is: it isn't moved, and nothing is moved because of it. A clash that is
 * already there shows too, so this also answers "what starts too early now?".
 */
export function rippleDates(doc: Doc, id: string, start: Day, end: Day, keep: ReadonlySet<string> = new Set()): Ripple[] {
  const root = doc.itemById.get(id);
  if (!root) return [];
  const at = new Map<string, { start: Day; end: Day }>([[id, { start, end }]]);
  const out = new Map<string, Ripple>();
  const queue: Item[] = [root];
  // Links never loop in a valid plan; the cap only keeps a broken one from hanging.
  for (let guard = 0; queue.length && guard < 10_000; guard++) {
    const cur = queue.shift()!;
    const c = at.get(cur.id)!;
    for (const dep of dependentsOf(doc, cur.id)) {
      if (dep.done || dep.id === id || keep.has(dep.id)) continue;
      const now = at.get(dep.id) ?? { start: dep.start, end: dep.end };
      const need = earliestAfter(doc, cur, dep, c.start, c.end) - now.start;
      if (need <= 0) continue;
      const from = { start: dep.start, end: dep.end };
      if (dep.fixed) { out.set(dep.id, { id: dep.id, from, to: from, because: cur.id, fixed: true }); continue; }
      const to = { start: now.start + need, end: now.end + need };
      at.set(dep.id, to);
      out.set(dep.id, { id: dep.id, from, to, because: cur.id, ...(dep.ready ? { auto: true } : {}) });
      queue.push(dep);
    }
  }
  return [...out.values()].sort((a, b) => a.from.start - b.from.start || a.id.localeCompare(b.id));
}

/** New dates for several items at once (one change in the history, so one question about logging them). */
export function setDatesOf(doc: Doc, moves: Array<{ id: string; start: Day; end: Day }>): string {
  let d = doc;
  for (const m of moves) {
    const it = d.itemById.get(m.id);
    // A "when ready" milestone takes its date from what it waits on: its line stays as it is.
    if (!it || (it.ready && moves[0]?.id !== m.id) || (it.start === m.start && it.end === m.end)) continue;
    d = parseDoc(setItemDates(d, m.id, m.start, m.end), { today: doc.today });
  }
  return d.text;
}

export function setDone(doc: Doc, id: string, done: boolean): string {
  return setFlag(doc, id, 'done', done);
}

/**
 * Open work that comes before an item, in the order it happens: everything it waits on (its `after`
 * links, all the way back) and the earlier phases of its own initiative, with what those wait on.
 * Something can only be marked done once all of this is done.
 */
export function openBefore(doc: Doc, id: string): Item[] {
  const it = doc.itemById.get(id);
  if (!it) return [];
  const seen = new Set<string>([id]);
  const out: Item[] = [];
  const visit = (x: Item) => {
    const ini = doc.initiatives.find((i) => i.id === x.initiativeId);
    const earlier = (ini?.items ?? []).filter((o) => o.id !== x.id && o.end < x.start);
    const waits = x.after.map((a) => doc.itemById.get(a)).filter((o): o is Item => !!o);
    for (const o of [...waits, ...earlier]) {
      if (seen.has(o.id)) continue;
      seen.add(o.id);
      if (!o.done) out.push(o);
      visit(o);
    }
  };
  visit(it);
  return out.sort((a, b) => a.start - b.start);
}

/** Marks an item done together with all the open work before it (see `openBefore`). */
export function setDoneWithBefore(doc: Doc, id: string): string {
  let text = doc.text;
  for (const o of [...openBefore(doc, id), doc.itemById.get(id)!]) {
    const d = parseDoc(text);
    if (d.itemById.get(o.id) && !d.itemById.get(o.id)!.done) text = setDone(d, o.id, true);
  }
  return text;
}

/** Flags an initiative as blocked (with a reason), or clears the flag when `reason` is null. */
export function setBlocked(doc: Doc, initiativeId: string, reason: string | null): string {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (!ini) throw new Error(`No initiative with id "${initiativeId}"`);
  return rewriteHeading(doc, ini.line, { blocked: reason === null ? undefined : { reason: reason.replace(/"/g, "'").trim() } });
}

/** Sets how an initiative's phases are laid out; null goes back to the plan's default. */
export function setLanes(doc: Doc, initiativeId: string, lanes: LaneMode | null): string {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (!ini) throw new Error(`No initiative with id "${initiativeId}"`);
  return rewriteHeading(doc, ini.line, { lanes: lanes ?? undefined });
}


/**
 * Rewrites an initiative heading with its flags in one order: title, maybe or timeframe, skipped phases, lanes, blocked, snoozed.
 * `base` replaces the title part (title plus its maybe window or timeframe).
 */
export function rewriteHeading(doc: Doc, ln: number, patch: { blocked?: { reason: string }; lanes?: LaneMode; laneCount?: number; base?: string; snoozed?: string | null }): string {
  const line = doc.lines[ln]!;
  const m = /^(\s*##\s+)(.*?)(\s*\/\/.*)?$/.exec(line)!;
  const cur = headingFlags(m[2]!, doc.phaseById);
  const { snoozed: snoozePatch, ...rest } = patch;
  const next = { ...cur, ...rest };
  // The snooze as written (`Jan 12 "why"` after `snoozed until`); a patch passes it ready-written, or null to drop it.
  const snoozed = snoozePatch === undefined ? (cur.snoozed ? `${cur.snoozed.when} "${cur.snoozed.reason}"` : undefined) : snoozePatch ?? undefined;
  const out = `${m[1]}${next.base}${next.skips?.length ? `  no ${next.skips.join(' ')}` : ''}${next.lanes || (next.laneCount ?? 0) > 1 ? `  lanes${next.lanes ? ` ${next.lanes}` : ''}${(next.laneCount ?? 0) > 1 ? ` ${next.laneCount}` : ''}` : ''}${next.blocked ? `  blocked "${next.blocked.reason}"` : ''}${snoozed ? `  snoozed until ${snoozed}` : ''}${m[3] ?? ''}`;
  return replaceLines(doc.text, new Map([[ln, out]]));
}

export function setFixed(doc: Doc, id: string, fixed: boolean): string {
  return setFlag(doc, id, 'fixed', fixed);
}

function setFlag(doc: Doc, id: string, flag: 'done' | 'fixed', on: boolean): string {
  const it = doc.itemById.get(id);
  if (!it) throw new Error(`No item with id "${id}"`);
  const line = doc.lines[it.line]!;
  if (on === it[flag]) return doc.text;
  const done = on;
  if (done) {
    const toks = tokenize(line);
    const lastEnd = toks.length ? toks[toks.length - 1]!.end : line.length;
    return replaceLines(doc.text, new Map([[it.line, `${line.slice(0, lastEnd)} ${flag}${line.slice(lastEnd)}`]]));
  }
  const toks = tokenize(line).filter((t) => !t.quoted && t.text === flag);
  let out = line;
  for (const t of toks.reverse()) out = out.slice(0, t.start).replace(/\s+$/, '') + out.slice(t.end);
  return replaceLines(doc.text, new Map([[it.line, out]]));
}

/** Replaces 1-based inclusive line range [from, to] with `text` (which may span several lines or be empty). */
export function editLines(source: string, from: number, to: number, text: string): string {
  const lines = source.split(/\r?\n/);
  if (from < 1 || to < from - 1 || from > lines.length + 1) throw new Error(`Line range ${from}-${to} is outside the file (1-${lines.length})`);
  const replacement = text === '' ? [] : text.split(/\r?\n/);
  lines.splice(from - 1, Math.max(0, to - from + 1), ...replacement);
  return lines.join('\n');
}

export function numbered(text: string): string {
  return text.split(/\r?\n/).map((l, i) => `${String(i + 1).padStart(3, ' ')}| ${l}`).join('\n');
}

/**
 * Sets (or removes, with value null) a header directive such as `brand accent #4F46E5`.
 * `key` is the directive plus its sub-key, e.g. ["brand", "accent"].
 */
export function upsertDirective(text: string, key: [string, string?], value: string | null): string {
  const lines = text.split(/\r?\n/);
  const match = (l: string) => {
    const t = tokenize(l);
    return t[0]?.text === key[0] && (key[1] === undefined || t[1]?.text === key[1]);
  };
  const idx = lines.findIndex(match);
  // Names with spaces need quotes; dates never take them (`range "Dec 2026 .. Mar 2028"` isn't a range).
  const isDate = key[0] === 'range' || key[0] === 'today';
  const quoted = value !== null && !isDate && /\s/.test(value) ? `"${value.replace(/"/g, "'")}"` : value;
  const line = value === null ? null : [key[0], key[1], quoted].filter(Boolean).join(' ');
  if (idx >= 0) {
    if (line === null) lines.splice(idx, 1);
    else lines[idx] = line;
    return lines.join('\n');
  }
  if (line === null) return text;
  // Insert after the last header line among plan/range/today/brand, before phases and headings.
  let at = 0;
  lines.forEach((l, i) => {
    const h = tokenize(l)[0]?.text;
    if (h && ['plan', 'gantt', 'range', 'today', 'year', 'lanes', 'brand'].includes(h) && !l.trim().startsWith('#')) at = i + 1;
  });
  lines.splice(at, 0, line);
  return lines.join('\n');
}
