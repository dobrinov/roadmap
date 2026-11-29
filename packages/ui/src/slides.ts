/**
 * What the presentation's list slides show, worked out without React so it can be tested.
 * Lists are never cut: they are ranked so the most important rows come first, then split
 * into pages that become continuation slides ("Key dates ahead (2 of 3)").
 */
import {
  type DateChange, type DateChangeView, type Day, type Doc, type Issue, type Item,
  describeDateChange, formatLong, formatShort, isEvent, itemTitle, ymd,
} from '@gantt/core';
import { healthIssues } from './health';

/** Rows on one list slide. Risks carry a second line of detail, so fewer of them fit. */
export const PAGE_ROWS = 8;
export const RISK_ROWS = 6;

/** Splits rows into slide-sized pages. Every row lands on exactly one page. */
export function paginate<T>(rows: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let k = 0; k < rows.length; k += size) out.push(rows.slice(k, k + size));
  return out;
}

/** "Key dates ahead", or "Key dates ahead (2 of 3)" when the list runs over several slides. */
export function pageTitle(title: string, page: number, pages: number): string {
  return pages > 1 ? `${title} (${page + 1} of ${pages})` : title;
}

/** "Mar 1 – Jun 30", with years when the stretch crosses into another year ("Nov 1, 2026 – Feb 28, 2027"). */
export function spanText(from: Day, to: Day): string {
  return ymd(from).year === ymd(to).year ? `${formatShort(from)} – ${formatShort(to)}` : `${formatLong(from)} – ${formatLong(to)}`;
}

/** Goals in the deck. The company view has one goal per team that works on it, so a shared goal counts once. */
export function goalCount(visions: Doc['visions']): number {
  return new Set(visions.map((v) => v.title.trim().toLowerCase())).size;
}

/** Company view: the team (plan) an item comes from. */
export function teamOf(doc: Doc, it: Item): string | undefined {
  return doc.sections?.find((x) => x.visionIds.includes(it.visionId))?.title;
}

/**
 * Key dates ahead: events still to happen in the window. Done ones are over, so they are left out.
 * Agreed dates come first (they are what stakeholders hold us to), then by date.
 */
export function keyDates(doc: Doc, today: Day, to: Day): Item[] {
  return doc.items
    .filter((it) => isEvent(doc, it) && !it.done && it.start >= today && it.start <= to)
    .sort((a, b) => Number(b.fixed) - Number(a.fixed) || a.start - b.start);
}

export interface Delivered { id: string; when: Day; what: string; team?: string }

/**
 * What we delivered: every finished item (bars as well as milestones) that ended in the window.
 * Only `done` counts: a milestone whose day has passed but isn't marked done was missed, not shipped.
 */
export function delivered(doc: Doc, from: Day, hidden: Record<string, boolean> = {}): Delivered[] {
  const open = new Set(doc.initiatives.filter((i) => i.maybe).map((i) => i.id));
  return doc.items
    .filter((it) => it.done && !hidden[it.phase] && !open.has(it.initiativeId) && it.end >= from)
    .map((it) => ({ id: it.id, when: isEvent(doc, it) ? it.start : it.end, what: itemTitle(doc, it), team: teamOf(doc, it) }))
    .sort((a, b) => b.when - a.when);
}

/**
 * Risks worth a slide, most important first: anything about an agreed date, then errors before warnings,
 * then the latest work first. Ties keep the order the checks found them in.
 */
export function rankRisks(doc: Doc, issues: Issue[], today: Day): Issue[] {
  const item = (x: Issue) => (x.itemId ? doc.itemById.get(x.itemId) : undefined);
  const agreed = (x: Issue) => Number(!!x.agreed || !!item(x)?.fixed || x.title.startsWith('Agreed date'));
  const late = (x: Issue) => (x.kind === 'overdue' && item(x) ? today - item(x)!.end : 0);
  // What counts is what Plan health counts; a clash between teams is listed once, not again for the team causing it.
  return healthIssues(issues)
    .filter((x) => !x.causeOf && (!x.itemId || doc.itemById.has(x.itemId)))
    .map((x, k) => ({ x, k }))
    .sort((a, b) => agreed(b.x) - agreed(a.x)
      || Number(b.x.severity === 'error') - Number(a.x.severity === 'error')
      || late(b.x) - late(a.x)
      || a.k - b.k)
    .map(({ x }) => x);
}

/**
 * Dates that moved since `from`: one row per item, from where it was before its first move to where it is
 * after its last (an item moved twice is one change, not two). Agreed dates first, then the biggest moves.
 */
export function netMoves(doc: Doc, changes: DateChange[], from: Day): DateChangeView[] {
  const byItem = new Map<string, DateChange[]>();
  for (const c of [...changes].filter((c) => c.on >= from).sort((a, b) => a.on - b.on || a.line - b.line)) {
    byItem.set(c.id, [...(byItem.get(c.id) ?? []), c]);
  }
  // The reasons given for each move are kept, and it is a re-scope if any of the moves was.
  const net = [...byItem.values()].map((cs): DateChange => {
    const reasons = [...new Set(cs.map((c) => c.reason).filter((r): r is string => !!r))];
    const last = cs[cs.length - 1]!;
    return {
      ...last, from: cs[0]!.from, name: cs[0]!.name ?? last.name,
      ...(reasons.length ? { reason: reasons.join('; ') } : {}), ...(cs.some((c) => c.rescope) ? { rescope: true } : {}),
    };
  });
  const size = (c: DateChange) => Math.max(Math.abs(c.to.end - c.from.end), Math.abs(c.to.start - c.from.start));
  const fixed = (c: DateChange) => Number(!!doc.itemById.get(c.id)?.fixed);
  return net
    .sort((a, b) => fixed(b) - fixed(a) || size(b) - size(a) || a.line - b.line)
    .map((c) => describeDateChange(doc, c));
}

export interface BaselineRow { key: string; what: string; from: string; to: string; fixed: boolean; days: number }

const whenOf = (doc: Doc, it: Item) => (isEvent(doc, it) || it.start === it.end ? formatShort(it.start) : `${formatShort(it.start)} – ${formatShort(it.end)}`);

/**
 * What changed since the baseline, one row per item: a new date and being marked done are one row
 * ("Mar 1 → Mar 8, done"), not two. Agreed dates first, then the biggest moves; added, removed and
 * done-only rows after them, in file order.
 */
export function baselineRows(before: Doc, after: Doc): BaselineRow[] {
  // Items match by id, or by their place in the initiative when they have none (as in describeChanges).
  const key = (d: Doc, it: Item) => (it.explicitId ? it.id
    : `${it.initiativeId}/${it.phase}/${d.initiatives.find((i) => i.id === it.initiativeId)?.items.filter((x) => x.phase === it.phase).indexOf(it)}`);
  const A = new Map(before.items.map((it) => [key(before, it), it] as const));
  const B = new Map(after.items.map((it) => [key(after, it), it] as const));
  const rows: BaselineRow[] = [];
  for (const [k, b] of B) {
    const a = A.get(k);
    const base = { key: k, what: itemTitle(after, b), fixed: b.fixed };
    if (!a) { rows.push({ ...base, from: '—', to: whenOf(after, b), days: 0 }); continue; }
    const moved = a.start !== b.start || a.end !== b.end;
    if (!moved && a.done === b.done) continue;
    const done = a.done === b.done ? '' : b.done ? 'done' : 'reopened';
    rows.push({
      ...base,
      from: moved ? whenOf(before, a) : a.done ? 'done' : 'open',
      to: moved ? [whenOf(after, b), done].filter(Boolean).join(', ') : done || 'open',
      days: moved ? Math.max(Math.abs(b.end - a.end), Math.abs(b.start - a.start)) : 0,
    });
  }
  for (const [k, a] of A) if (!B.has(k)) rows.push({ key: `-${k}`, what: itemTitle(before, a), from: whenOf(before, a), to: 'removed', fixed: a.fixed, days: 0 });
  const titles = new Set(before.initiatives.map((i) => i.title));
  for (const ini of after.initiatives) if (!titles.has(ini.title)) rows.push({ key: `#${ini.id}`, what: ini.title, from: '—', to: 'new initiative', fixed: false, days: 0 });
  return rows
    .map((r, k) => ({ r, k }))
    .sort((a, b) => Number(b.r.fixed) - Number(a.r.fixed) || b.r.days - a.r.days || a.k - b.k)
    .map(({ r }) => r);
}
