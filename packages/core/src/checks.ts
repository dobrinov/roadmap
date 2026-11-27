import { type Day, formatShort } from './dates';
import { docToday } from './parse';
import type { Doc, Initiative, Item } from './types';

export type Severity = 'error' | 'warning' | 'info' | 'note';

export interface Issue {
  id: string;
  severity: Severity;
  kind: 'diagnostic' | 'overdue' | 'stale' | 'dependency' | 'buffer' | 'missing-phase';
  title: string;
  detail: string;
  itemId?: string;
  initiativeId?: string;
  line?: number;
}

export function itemTitle(doc: Doc, it: Item): string {
  if (it.label) return it.label;
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
  const phase = doc.phaseById.get(it.phase)?.name ?? it.phase;
  return ini ? `${ini.title} ${phase}` : phase;
}

/** Items that list `id` in their `after`. */
export function dependentsOf(doc: Doc, id: string): Item[] {
  return doc.items.filter((it) => it.after.includes(id));
}

function isMilestone(doc: Doc, it: Item) {
  return doc.phaseById.get(it.phase)?.style === 'milestone';
}

export function computeIssues(doc: Doc, today: Day = docToday(doc)): Issue[] {
  const issues: Issue[] = [];
  for (const d of doc.diagnostics) {
    issues.push({
      id: `diag-${d.line}-${issues.length}`, severity: d.severity === 'error' ? 'error' : 'warning', kind: 'diagnostic',
      title: `Line ${d.line + 1}: ${d.message}`, detail: doc.lines[d.line]?.trim() ?? '', line: d.line,
    });
  }

  for (const it of doc.items) {
    if (it.done) continue;
    const phase = doc.phaseById.get(it.phase);
    const late = isMilestone(doc, it) ? it.start < today : it.end < today;
    if (!late) continue;
    const deps = dependentsOf(doc, it.id).filter((d) => !d.done);
    const days = today - it.end;
    const title = itemTitle(doc, it);
    // Blocking: an external wait, or something still waiting to start on it.
    const blocking = deps.filter((d) => d.start >= today);
    if (blocking.length > 0 || phase?.anywhere) {
      issues.push({
        id: `overdue-${it.id}`, severity: 'error', kind: 'overdue', itemId: it.id, initiativeId: it.initiativeId, line: it.line,
        title: `${title} is ${days} day${days === 1 ? '' : 's'} late`,
        detail: deps.length
          ? `Due ${formatShort(it.end)} and still open. ${deps.map((d) => itemTitle(doc, d)).join(', ')} depend${deps.length === 1 ? 's' : ''} on it.`
          : `Due ${formatShort(it.end)} and still open.`,
      });
    } else {
      issues.push({
        id: `stale-${it.id}`, severity: 'info', kind: 'stale', itemId: it.id, initiativeId: it.initiativeId, line: it.line,
        title: `${title} is still open`,
        detail: `Planned to end ${formatShort(it.end)}. Mark it done, or give it more time.`,
      });
    }
  }

  for (const t of doc.items) {
    if (t.done) continue;
    for (const ref of t.after) {
      const s = doc.itemById.get(ref);
      if (!s || s.done) continue;
      const clash = isMilestone(doc, s) ? t.start < s.start : t.start <= s.end;
      if (clash) {
        issues.push({
          id: `dep-${s.id}-${t.id}`, severity: 'error', kind: 'dependency', itemId: t.id, initiativeId: t.initiativeId, line: t.line,
          title: t.fixed
            ? `Committed date at risk: ${itemTitle(doc, t)}`
            : `${itemTitle(doc, t)} starts before ${itemTitle(doc, s)} finishes`,
          detail: `Starts ${formatShort(t.start)}, but ${itemTitle(doc, s)} ends ${formatShort(s.end)}.`,
        });
      }
    }
  }

  for (const rule of doc.rules) {
    if (rule.kind !== 'buffer') continue;
    for (const it of doc.items) {
      if (it.phase !== rule.phase || it.done) continue;
      const preds = predecessors(doc, it);
      if (preds.length === 0) continue;
      const last = Math.max(...preds.map((p) => p.end));
      const gap = it.start - last - 1;
      if (gap < rule.days) {
        const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
        issues.push({
          id: `buffer-${it.id}`, severity: 'warning', kind: 'buffer', itemId: it.id, initiativeId: it.initiativeId, line: it.line,
          title: `${itemTitle(doc, it)} is too close to what comes before`,
          detail: `${gap < 0 ? 'No' : `${gap} day${gap === 1 ? '' : 's'} of`} buffer${ini ? ` in ${ini.title}` : ''}; your rule asks for ${rule.days / 7 >= 1 && rule.days % 7 === 0 ? `${rule.days / 7} week${rule.days === 7 ? '' : 's'}` : `${rule.days} days`}.`,
        });
      }
    }
  }

  for (const ini of doc.initiatives) {
    if (ini.maybe || ini.items.length === 0) continue;
    for (const ph of doc.phases) {
      if (!ph.required) continue;
      if (!ini.items.some((it) => it.phase === ph.id)) {
        issues.push({
          id: `missing-${ini.id}-${ph.id}`, severity: 'note', kind: 'missing-phase', initiativeId: ini.id, line: ini.line,
          title: `${ini.title} has no ${ph.name.toLowerCase()}`, detail: `${ph.name} is a required phase in this process.`,
        });
      }
    }
  }
  return issues;
}

/** Explicit `after` items, or else the previous item in the same initiative. */
export function predecessors(doc: Doc, it: Item): Item[] {
  const explicit = it.after.map((id) => doc.itemById.get(id)).filter((x): x is Item => !!x);
  if (explicit.length) return explicit;
  const ini = doc.initiatives.find((i) => i.id === it.initiativeId);
  const before = (ini?.items ?? []).filter((o) => o !== it && o.end < it.start && !isMilestone(doc, o));
  if (!before.length) return [];
  return [before.reduce((a, b) => (b.end > a.end ? b : a))];
}

export type Tone = 'risk' | 'watch' | 'ok' | 'done' | 'maybe';

export interface Status {
  tone: Tone;
  text: string;
}

/** A one-line status for a set of items (an initiative or a vision). */
export function statusOf(doc: Doc, items: Item[], issues: Issue[], today: Day = docToday(doc)): Status {
  const ids = new Set(items.map((i) => i.id));
  const mine = issues.filter((x) => x.itemId && ids.has(x.itemId));
  if (mine.some((x) => x.severity === 'error')) return { tone: 'risk', text: mine.find((x) => x.severity === 'error')!.title };
  if (mine.some((x) => x.severity === 'warning')) return { tone: 'watch', text: mine.find((x) => x.severity === 'warning')!.title };
  const active = items.filter((it) => !it.done && it.start <= today && today <= it.end);
  const waiting = active.find((a) => doc.phaseById.get(a.phase)?.anywhere);
  if (waiting) return { tone: 'watch', text: `Waiting on ${waiting.by ?? 'someone else'}` };
  if (active.length) return { tone: 'ok', text: `In progress: ${doc.phaseById.get(active[0]!.phase)?.name ?? active[0]!.phase}` };
  const next = items.filter((it) => it.start > today).sort((a, b) => a.start - b.start)[0];
  if (next) return { tone: 'ok', text: `Next: ${doc.phaseById.get(next.phase)?.name ?? next.phase} on ${formatShort(next.start)}` };
  if (items.length === 0) return { tone: 'maybe', text: 'Nothing scheduled' };
  return { tone: 'done', text: 'Done' };
}

export function initiativeStatus(doc: Doc, ini: Initiative, issues: Issue[], today?: Day): Status {
  if (ini.maybe) return { tone: 'maybe', text: ini.maybe.text ? `Undecided · maybe ${ini.maybe.text}` : 'Undecided' };
  return statusOf(doc, ini.items, issues, today);
}

/** Issues that count toward "N issues" (notes are informational only). */
export function countable(issues: Issue[]): Issue[] {
  return issues.filter((i) => i.severity !== 'note');
}
