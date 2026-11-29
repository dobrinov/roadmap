/**
 * Keeping a file's columns when the app rewrites a line.
 * People line their plans up in columns (phase, dates, id, …). When the app writes a line it pads each part to the
 * column the neighbouring lines use, so an edit doesn't leave one ragged line in a tidy block.
 */
import { tokenize } from './parse';
import type { Doc } from './types';

/** [start, end) of each part of a line, left to right. */
export type Cells = Array<[number, number]>;

/** Where a line's `// comment` starts (or its length). Quoted text may contain "//". */
function codeEnd(line: string): number {
  const toks = tokenize(line);
  const from = toks.length ? toks[toks.length - 1]!.end : 0;
  const c = line.indexOf('//', from);
  return c >= 0 ? c : line.length;
}

/** Splits `line` between `from` and `to` wherever more than one space (or a tab) separates words. Quoted text is one word. */
function runs(line: string, from: number, to: number): Cells {
  const out: Cells = [];
  for (const t of tokenize(line)) {
    if (t.start < from || t.start >= to) continue;
    const last = out[out.length - 1];
    if (last && line.slice(last[1], t.start) === ' ') last[1] = t.end;
    else out.push([t.start, t.end]);
  }
  return out;
}

/**
 * The parts of an item line: its phase, its dates, then each field after them (fields are told apart by two or
 * more spaces, so `after a b` and `by Apple` stay whole).
 */
export function itemCells(line: string, whenSpan: [number, number]): Cells {
  const indent = /^\s*/.exec(line)![0].length;
  const phaseEnd = line.slice(indent).search(/\s/);
  const end = codeEnd(line);
  return [[indent, phaseEnd < 0 ? line.length : indent + phaseEnd], [whenSpan[0], whenSpan[1]], ...runs(line, whenSpan[1], end)];
}

/** The parts of a line where every word is its own column (`phase build "Build" blue solid required`). */
export function wordCells(line: string): Cells {
  const end = codeEnd(line);
  return tokenize(line).filter((t) => t.start < end).map((t) => [t.start, t.end]);
}

/**
 * The column each part starts at in the neighbouring lines, as far as they agree. Agreement means most of the lines
 * that have that part start it at the same column, and at least two do (with a single neighbour, only its first
 * `single` columns count: further along, a match is likely to be chance). Stops at the first part they don't agree on.
 */
export function sharedColumns(neighbours: Cells[], single = 2): Array<number | undefined> {
  const cols: Array<number | undefined> = [];
  for (let k = 1; ; k++) {
    const starts = neighbours.filter((c) => c.length > k).map((c) => c[k]![0]);
    if (!starts.length) break;
    const counts = new Map<number, number>();
    for (const s of starts) counts.set(s, (counts.get(s) ?? 0) + 1);
    const [col, n] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]!;
    const agreed = n * 2 > starts.length && (n >= 2 || (neighbours.length === 1 && k <= single));
    if (!agreed) break;
    cols[k] = col;
  }
  return cols;
}

/**
 * Re-spaces `line` so part k starts at `cols[k]`. A part that can't reach its column (the one before it is too long)
 * gets a two-space gap, as does one that would reach it with less than `minGap` spaces (item fields are told apart by
 * two). Parts without a column keep the gap they had. The words themselves never change.
 */
export function layOut(line: string, cells: Cells, cols: Array<number | undefined>, minGap = 1): string {
  if (!cells.length) return line;
  let out = line.slice(0, cells[0]![1]);
  for (let k = 1; k < cells.length; k++) {
    const gap = cells[k]![0] - cells[k - 1]![1];
    const want = cols[k];
    const pad = want === undefined ? gap : want - out.length >= minGap ? want - out.length : 2;
    out += ' '.repeat(pad) + line.slice(cells[k]![0], cells[k]![1]);
  }
  return out + line.slice(cells[cells.length - 1]![1]);
}

/** The item lines that `line` should line up with: the rest of its initiative, or (when it is alone) every item line. */
function itemNeighbours(doc: Doc, line: number, initiativeId: string | undefined): Cells[] {
  const own = doc.items.filter((x) => x.initiativeId === initiativeId && x.line !== line);
  const pool = own.length ? own : doc.items.filter((x) => x.line !== line);
  return pool.map((x) => itemCells(doc.lines[x.line]!, x.whenSpan));
}

/** Pads a (re)written item line to the columns its initiative uses. `whenSpan` is where its dates are in `text`. */
export function alignItemLine(doc: Doc, line: number, text: string, whenSpan: [number, number], initiativeId?: string): string {
  const cols = sharedColumns(itemNeighbours(doc, line, initiativeId));
  return cols.length ? layOut(text, itemCells(text, whenSpan), cols, 2) : text;
}

/** Pads a (re)written `phase` line to the columns the other phase lines use. */
export function alignPhaseLine(doc: Doc, line: number, text: string): string {
  const others = doc.phases.filter((p) => p.line >= 0 && p.line !== line).map((p) => wordCells(doc.lines[p.line]!));
  const cols = sharedColumns(others, 3);
  return cols.length ? layOut(text, wordCells(text), cols) : text;
}
