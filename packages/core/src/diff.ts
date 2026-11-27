import { formatShort } from './dates';
import { itemTitle } from './checks';
import type { Doc, Item } from './types';

export interface DiffLine {
  kind: 'same' | 'add' | 'del';
  text: string;
}

/** Line diff (LCS). Fine for plan files, which are small. */
export function diffLines(a: string, b: string): DiffLine[] {
  const A = a.split(/\r?\n/);
  const B = b.split(/\r?\n/);
  const n = A.length, m = B.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    dp[i]![j] = A[i] === B[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  }
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ kind: 'same', text: A[i]! }); i++; j++; }
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) out.push({ kind: 'del', text: A[i++]! });
    else out.push({ kind: 'add', text: B[j++]! });
  }
  while (i < n) out.push({ kind: 'del', text: A[i++]! });
  while (j < m) out.push({ kind: 'add', text: B[j++]! });
  return out;
}

/** Only changed lines plus one line of context, with "…" gaps. */
export function compactDiff(lines: DiffLine[], context = 1): Array<DiffLine | { kind: 'gap'; text: string }> {
  const keep = new Set<number>();
  lines.forEach((l, i) => {
    if (l.kind !== 'same') for (let k = i - context; k <= i + context; k++) keep.add(k);
  });
  const out: Array<DiffLine | { kind: 'gap'; text: string }> = [];
  let last = -1;
  lines.forEach((l, i) => {
    if (!keep.has(i)) return;
    if (last !== -1 && i > last + 1) out.push({ kind: 'gap', text: '…' });
    out.push(l);
    last = i;
  });
  return out;
}

export interface Change {
  what: string;
  from: string;
  to: string;
}

function when(doc: Doc, it: Item): string {
  const ms = doc.phaseById.get(it.phase)?.style === 'milestone';
  return ms || it.start === it.end ? formatShort(it.start) : `${formatShort(it.start)} – ${formatShort(it.end)}`;
}

/** Human-readable "what moved" between two versions of a plan. */
export function describeChanges(before: Doc, after: Doc): Change[] {
  const out: Change[] = [];
  const key = (d: Doc, it: Item) => (it.explicitId ? it.id : `${it.initiativeId}/${it.phase}/${d.initiatives.find((i) => i.id === it.initiativeId)?.items.filter((x) => x.phase === it.phase).indexOf(it)}`);
  const A = new Map(before.items.map((it) => [key(before, it), it] as const));
  const B = new Map(after.items.map((it) => [key(after, it), it] as const));
  for (const [k, b] of B) {
    const a = A.get(k);
    if (!a) { out.push({ what: itemTitle(after, b), from: '—', to: when(after, b) }); continue; }
    if (a.start !== b.start || a.end !== b.end) out.push({ what: itemTitle(after, b), from: when(before, a), to: when(after, b) });
    if (a.done !== b.done) out.push({ what: itemTitle(after, b), from: a.done ? 'done' : 'open', to: b.done ? 'done' : 'open' });
  }
  for (const [k, a] of A) if (!B.has(k)) out.push({ what: itemTitle(before, a), from: when(before, a), to: 'removed' });
  const ti = new Set(before.initiatives.map((i) => i.title));
  for (const ini of after.initiatives) if (!ti.has(ini.title)) out.push({ what: ini.title, from: '—', to: 'new initiative' });
  return out;
}
