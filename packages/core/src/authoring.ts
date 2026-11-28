/**
 * Edits made by touching the chart: adding, renaming, removing and linking things.
 * Like the edits in edit.ts, each one changes as few lines as it can and keeps everything else as written.
 */
import type { Day } from './dates';
import { MONTHS, ymd } from './dates';
import { formatDateFor, formatWhen, replaceLines, rewriteHeading, shiftItem } from './edit';
import { headingFlags, parse, slugify, tokenize } from './parse';
import { phaseLine } from './templates';
import type { Doc, Item, Phase, PhaseStyle } from './types';

const HEADER_WORDS = ['plan', 'gantt', 'range', 'today', 'year', 'lanes', 'brand', 'rule'];

/** An id no item uses yet, built from `base`. */
export function freshId(doc: Doc, base: string): string {
  const b = slugify(base).slice(0, 32).replace(/-+$/, '') || 'item';
  const taken = new Set(doc.items.map((i) => i.id));
  let id = b;
  for (let n = 2; taken.has(id); n++) id = `${b}-${n}`;
  return id;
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
function rewriteTail(doc: Doc, it: Item, patch: { id?: string; label?: string | null; by?: string | null; after?: string[]; lane?: number | null }): string {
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
  const parts = [
    id, label !== undefined ? `"${label.replace(/"/g, "'")}"` : undefined, by ? `by ${/\s/.test(by.trim()) ? `"${by.trim().replace(/"/g, "'")}"` : by.trim()}` : undefined,
    lane ? `lane ${lane}` : undefined, after.length ? `after ${after.join(' ')}` : undefined, it.done ? 'done' : undefined, it.fixed ? 'fixed' : undefined,
  ].filter(Boolean);
  const comment = c >= 0 ? `  ${line.slice(c)}` : '';
  return `${line.slice(0, end)}${parts.length ? gap + parts.join('  ') : ''}${comment}`;
}

function setTail(doc: Doc, id: string, patch: Parameters<typeof rewriteTail>[2]): string {
  const it = itemOf(doc, id);
  return replaceLines(doc.text, new Map([[it.line, rewriteTail(doc, it, patch)]]));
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
  const from = d.itemById.get(named.id)!.line;
  const line = d.lines[from]!;
  const lines = d.lines.slice();
  lines.splice(from, 1);
  let at: number;
  if (before) at = before.line > from ? before.line - 1 : before.line;
  else {
    const rest = parse(lines.join('\n'));
    const ini = rest.initiatives.find((i) => i.line === (target.line > from ? target.line - 1 : target.line))!;
    at = blockOf(rest, ini.line, 2)[1] + 1;
  }
  lines.splice(at, 0, line);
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
  const next = freshId(doc, `${ini?.title ?? ''} ${it.phase}`);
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
}

/** Adds a phase to an initiative, after its last line. Returns the new item's id. */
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
  const id = freshId(d, `${ini.title.split(/\s+/).slice(0, 3).join(' ')} ${ph.id}`);
  const single = ph.style === 'milestone' || spec.start === spec.end;
  const when = formatWhen(d, { phase: ph.id, form: single ? 'single' : 'range', softEnd: false, tentative: false }, spec.start, single ? spec.start : spec.end);
  const parts = [pad(ph.id, 10) + pad(when, 20) + id];
  if (spec.label) parts.push(`"${spec.label.replace(/"/g, "'")}"`);
  if (after.length) parts.push(`after ${after.join(' ')}`);
  const line = parts.join('  ');
  const at = ini.items.length ? Math.max(...ini.items.map((i) => i.line)) + 1 : ini.line + 1;
  const lines = text.split(/\r?\n/);
  lines.splice(at, 0, line);
  return { text: lines.join('\n'), id };
}

export function deleteItem(doc: Doc, id: string): string {
  const it = itemOf(doc, id);
  const text = replaceLines(doc.text, new Map([[it.line, null]]));
  return it.explicitId ? dropRefs(text, new Set([id])) : text;
}

/** The lines a heading owns: from the heading to just before the next heading of the same or a higher level. */
function blockOf(doc: Doc, line: number, level: 1 | 2): [number, number] {
  const isStop = (l: string) => (level === 1 ? /^\s*#\s/.test(l) : /^\s*#{1,2}\s/.test(l));
  let end = doc.lines.length - 1;
  for (let i = line + 1; i < doc.lines.length; i++) if (isStop(doc.lines[i]!)) { end = i - 1; break; }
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
  if (at === undefined) {
    while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop();
    lines.push('', ...moved, '');
  } else lines.splice(at, 0, '', ...moved);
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
  while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop();
  lines.push('', heading, '');
  return { text: lines.join('\n'), line: lines.length - 2 };
}

export function renameVision(doc: Doc, visionId: string, title: string): string {
  const v = doc.visions.find((x) => x.id === visionId);
  if (!v || v.line < 0 || !/^\s*#\s/.test(doc.lines[v.line] ?? '')) throw new Error('That goal has no heading to rename');
  const line = doc.lines[v.line]!;
  const c = /\s+\/\/.*$/.exec(line)?.[0] ?? '';
  return replaceLines(doc.text, new Map([[v.line, `# ${title.trim()}${c}`]]));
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
  return headingFlags(m[1]!).base;
}

const monthDay = (doc: Doc, d: Day) => formatDateFor(doc, d);

/** Sets (or clears, with null) an initiative's planned timeframe. An undecided initiative becomes committed. */
export function setInitiativeWindow(doc: Doc, initiativeId: string, win: { start: Day; end: Day } | null): string {
  const ini = doc.initiatives.find((i) => i.id === initiativeId);
  if (!ini) throw new Error(`No initiative with id "${initiativeId}"`);
  const base = win ? `${ini.title}  ${monthDay(doc, win.start)} .. ${monthDay(doc, Math.max(win.start, win.end))}` : ini.title;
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
  const next = phaseLine({ ...ph, ...patch, name: (patch.name ?? ph.name).replace(/"/g, "'").trim() || ph.name });
  return replaceLines(d.text, new Map([[ph.line, `${next}${c >= 0 ? `  ${line.slice(c)}` : ''}`]]));
}

/** Adds a phase to the process, before its first milestone (launches usually come last). Returns its id. */
export function addPhase(doc: Doc, spec: { name: string; color: string; style?: PhaseStyle; required?: boolean; anywhere?: boolean }): { text: string; id: string } {
  const d = doc.phases.some((p) => p.line >= 0) ? doc : parse(materializeProcess(doc));
  const taken = new Set(d.phases.map((p) => p.id));
  const base = slugify(spec.name).slice(0, 16) || 'phase';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}${n}`;
  const line = phaseLine({ id, name: spec.name, color: spec.color, style: spec.style ?? 'solid', required: !!spec.required, anywhere: !!spec.anywhere });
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

/** `range Aug 2026 .. Mar 2027` for the given days (whole months). */
export function rangeLine(start: Day, end: Day): string {
  const s = ymd(start), e = ymd(end);
  return `${MONTHS[s.month0]} ${s.year} .. ${MONTHS[e.month0]} ${e.year}`;
}
