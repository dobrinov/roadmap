import { type Day, MONTHS, inferYear, ymd } from './dates';
import { headingFlags, parse as parseDoc, tokenize } from './parse';
import { dependentsOf, isEvent } from './checks';
import type { Doc, Item, LaneMode } from './types';

/** Formats a day the way a person would write it in this file ("Nov 18", or "Nov 18 2027" when ambiguous). */
export function formatDateFor(doc: Doc, day: Day): string {
  const { year, month0, date } = ymd(day);
  const short = `${MONTHS[month0]} ${date}`;
  return inferYear(month0, doc.refDay) === year ? short : `${short} ${year}`;
}

export function formatWhen(doc: Doc, it: Pick<Item, 'phase' | 'form' | 'softEnd' | 'tentative'>, start: Day, end: Day): string {
  const milestone = doc.phaseById.get(it.phase)?.style === 'milestone';
  const q = it.tentative ? '?' : '';
  if (milestone || (it.form === 'single' && start === end)) return `${formatDateFor(doc, start)}${q}`;
  const len = end - start + 1;
  if (it.form === 'duration') {
    return len % 7 === 0 ? `${formatDateFor(doc, start)}${q} +${len / 7}w` : `${formatDateFor(doc, start)}${q} +${len}d`;
  }
  return `${formatDateFor(doc, start)} .. ${it.softEnd ? '~' : ''}${formatDateFor(doc, end)}${q}`;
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

function rewriteWhen(doc: Doc, it: Item, start: Day, end: Day): string {
  const line = doc.lines[it.line]!;
  const [a, b] = it.whenSpan;
  const next = formatWhen(doc, it, start, end);
  let rest = line.slice(b);
  const lead = /^[ \t]*/.exec(rest)![0].length;
  if (lead > 0 && rest.length > lead) {
    // Keep columns aligned: absorb or add padding after the date.
    const diff = next.length - (b - a);
    const keep = Math.max(1, lead - diff);
    rest = ' '.repeat(keep) + rest.slice(lead);
  }
  return line.slice(0, a) + next + rest;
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
    repl.set(it.line, rewriteWhen(doc, it, m.to.start, m.to.end));
  }
  return { text: replaceLines(doc.text, repl), moves: [...moves.values()], blocked: [...blocked] };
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
 * Rewrites an initiative heading with its flags in one order: title, maybe or timeframe, lanes, blocked.
 * `base` replaces the title part (title plus its maybe window or timeframe).
 */
export function rewriteHeading(doc: Doc, ln: number, patch: { blocked?: { reason: string }; lanes?: LaneMode; base?: string }): string {
  const line = doc.lines[ln]!;
  const m = /^(\s*##\s+)(.*?)(\s*\/\/.*)?$/.exec(line)!;
  const cur = headingFlags(m[2]!);
  const next = { ...cur, ...patch };
  const out = `${m[1]}${next.base}${next.lanes ? `  lanes ${next.lanes}` : ''}${next.blocked ? `  blocked "${next.blocked.reason}"` : ''}${m[3] ?? ''}`;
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
  const quoted = value !== null && /\s/.test(value) ? `"${value.replace(/"/g, "'")}"` : value;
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
